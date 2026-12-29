<?php
declare(strict_types=1);

// Телефон принадлежит профилю. Номер и его ревизия не входят в общий объект user.
trait PhoneBinding {
    public const PHONE='__PHONE_VERSION__';
    public function agreementVersion():string {
        return $this->contactsEnabled?'__PHONE_AGREEMENT__':self::AGREEMENT;
    }
    public function privacyVersion():string {
        return $this->contactsEnabled?'__PHONE_PRIVACY__':self::PRIVACY;
    }
    private function phoneSchema():void {
        $this->db->exec('CREATE TABLE IF NOT EXISTS tvs_profile_phones (
            user_id TEXT PRIMARY KEY REFERENCES tvs_email_users(id) ON DELETE CASCADE,
            revision TEXT NOT NULL UNIQUE, number_hash TEXT NOT NULL UNIQUE, sealed TEXT NOT NULL,
            confirmed INTEGER NOT NULL, consent TEXT NOT NULL, accepted INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS tvs_phone_challenges (
            id TEXT PRIMARY KEY, user_id TEXT NOT NULL UNIQUE REFERENCES tvs_email_users(id) ON DELETE CASCADE,
            session_hash TEXT NOT NULL REFERENCES tvs_email_sessions(digest) ON DELETE CASCADE,
            number_hash TEXT NOT NULL, proof TEXT NOT NULL, expires INTEGER NOT NULL,
            tries INTEGER NOT NULL, ready INTEGER NOT NULL, consent TEXT NOT NULL, accepted INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS tvs_phone_sends (
            subject TEXT NOT NULL, number_hash TEXT NOT NULL, source TEXT NOT NULL, sent INTEGER NOT NULL);
            CREATE INDEX IF NOT EXISTS sms_sent ON tvs_phone_sends(sent);
            CREATE TABLE IF NOT EXISTS tvs_board_contacts (
            meeting_id TEXT PRIMARY KEY REFERENCES tvs_board_meetings(id) ON DELETE CASCADE,
            revision TEXT NOT NULL REFERENCES tvs_profile_phones(revision) ON DELETE CASCADE,
            consent TEXT NOT NULL, accepted INTEGER NOT NULL)');
    }
    private function phoneTable():bool {
        return (bool)$this->db->query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='tvs_profile_phones'")->fetchColumn();
    }
    private function smsReady():bool {
        return $this->contactsEnabled&&$this->sms!==null&&$this->smsDailyMax>=1&&$this->smsDailyMax<=50
            &&function_exists('sodium_crypto_aead_xchacha20poly1305_ietf_encrypt')
            &&function_exists('sodium_crypto_aead_xchacha20poly1305_ietf_decrypt');
    }
    private function phoneKey():string {
        return hash_hkdf('sha256',$this->pepper,32,'tusovka:profile-phone:v1');
    }
    private static function mobile(mixed $value):string {
        if (!is_string($value)||!preg_match('/^\+79[0-9]{9}$/D',$value)) throw new ApiError(400,'phone');
        return $value;
    }
    public function phoneStart(array $data,string $token,string $ip):array {
        if (!$this->smsReady()) throw new ApiError(503,'phonePaused');
        if (array_diff(array_keys($data),['op','profileId','number','phoneConsent'])) throw new ApiError(400,'fields');
        if (($data['phoneConsent']??null)!==self::PHONE) throw new ApiError(422,'consent');
        $owner=$data['profileId']??null;
        $number=self::mobile($data['number']??null);
        $addr=inet_pton($ip);
        if (!$addr) throw new ApiError(503,'unavailable');
        $source=$this->digest('sms-ip',$addr);
        $hash=$this->digest('mobile',$number);
        $id=bin2hex(random_bytes(32));
        $code=sprintf('%06d',random_int(0,999999));
        $this->atomic(function()use($owner,$token,$source,$hash,$id,$code){
            $subject=$this->digest('sms-user',$this->ownerHash($token,$owner));
            $this->phoneSchema();
            if ($this->query('SELECT 1 FROM tvs_profile_phones WHERE user_id=?',$owner)->fetchColumn())
                throw new ApiError(409,'phoneChanged');
            $now=time();
            $this->query('DELETE FROM tvs_phone_sends WHERE sent<=?',$now-86400);
            $this->query('DELETE FROM tvs_phone_challenges WHERE expires<=?',$now);
            $q=$this->query('SELECT COUNT(*) AS total, SUM(subject=?) AS person, SUM(number_hash=?) AS mobile,
                SUM(source=? AND sent>?) AS network, MAX(CASE WHEN subject=? OR number_hash=? THEN sent END) AS recent
                FROM tvs_phone_sends',$subject,$hash,$source,$now-3600,$subject,$hash)->fetch(PDO::FETCH_ASSOC);
            if ($q['total']>=$this->smsDailyMax||$q['person']>=3||$q['mobile']>=3||$q['network']>=8)
                throw new ApiError(429,'phoneLimit');
            $delay=(int)$q['recent']+60-$now;
            if ($delay>0) throw new ApiError(429,'phoneWait',$delay);
            $this->query('INSERT INTO tvs_phone_sends VALUES(?,?,?,?)',$subject,$hash,$source,$now);
            $this->query('DELETE FROM tvs_phone_challenges WHERE user_id=?',$owner);
            $this->query('INSERT INTO tvs_phone_challenges VALUES(?,?,?,?,?,?,5,0,?,?)',
                $id,$owner,$this->digest('session',$token),$hash,$this->digest('phone-code:'.$id,$code),$now+300,self::PHONE,$now);
        });
        // Доставка вне блокировки. Повторы и неясный результат шлюза тоже расходуют бюджет.
        try { ($this->sms)($number,$code); }
        catch (Throwable) {
            $this->query('DELETE FROM tvs_phone_challenges WHERE id=?',$id);
            throw new ApiError(503,'phoneDelivery',60);
        }
        if (!$this->query('UPDATE tvs_phone_challenges SET ready=1 WHERE id=? AND expires>?',$id,time())->rowCount())
            throw new ApiError(410,'phoneExpired');
        return ['id'=>$id,'retryAfter'=>60];
    }
    public function phoneVerify(array $data,string $token):array {
        if (!$this->smsReady()) throw new ApiError(503,'phonePaused');
        if (array_diff(array_keys($data),['op','profileId','id','number','code'])) throw new ApiError(400,'fields');
        $owner=$data['profileId']??null;
        $number=self::mobile($data['number']??null);
        $id=$data['id']??null;
        $code=$data['code']??null;
        if (!is_string($id)||!preg_match('/^[0-9a-f]{64}$/D',$id)||!is_string($code)||!preg_match('/^[0-9]{6}$/D',$code))
            throw new ApiError(400,'phoneCode');
        $error=$this->atomic(function()use($owner,$token,$number,$id,$code){
            $this->ownerHash($token,$owner);
            if (!$this->phoneTable()) throw new ApiError(410,'phoneExpired');
            $now=time();
            $hash=$this->digest('mobile',$number);
            $row=$this->query('SELECT proof,tries,accepted FROM tvs_phone_challenges WHERE id=? AND user_id=? AND session_hash=?
                AND number_hash=? AND consent=? AND ready=1 AND expires>? AND tries>0',
                $id,$owner,$this->digest('session',$token),$hash,self::PHONE,$now)->fetch(PDO::FETCH_ASSOC);
            if (!$row) throw new ApiError(410,'phoneExpired');
            if (!hash_equals($row['proof'],$this->digest('phone-code:'.$id,$code))) {
                $this->query('UPDATE tvs_phone_challenges SET tries=tries-1 WHERE id=?',$id);
                return $row['tries']<=1?new ApiError(410,'phoneExpired'):new ApiError(400,'phoneCode');
            }
            $this->query('DELETE FROM tvs_phone_challenges WHERE id=?',$id);
            // Не раскрываем наличие чужой привязки до подтверждения самого номера.
            if ($this->query('SELECT 1 FROM tvs_profile_phones WHERE number_hash=? OR user_id=?',$hash,$owner)->fetchColumn())
                return new ApiError(409,'phoneTaken');
            $revision=bin2hex(random_bytes(16));
            $nonce=random_bytes(SODIUM_CRYPTO_AEAD_XCHACHA20POLY1305_IETF_NPUBBYTES);
            $cipher=sodium_crypto_aead_xchacha20poly1305_ietf_encrypt($number,$owner.':'.$revision,$nonce,$this->phoneKey());
            $this->query('INSERT INTO tvs_profile_phones VALUES(?,?,?,?,?,?,?)',
                $owner,$revision,$hash,base64_encode($nonce.$cipher),$now,self::PHONE,$row['accepted']);
            return null;
        });
        if ($error) throw $error;
        return ['verified'=>true];
    }
    public function phoneRemove(array $data,string $token):array {
        if (array_diff(array_keys($data),['op','profileId','revision'])) throw new ApiError(400,'fields');
        return $this->atomic(function()use($token,$data){
            $owner=$data['profileId']??null;
            $this->ownerHash($token,$owner);
            if (!$this->phoneTable()||!is_string($data['revision']??null)||
                !$this->query('DELETE FROM tvs_profile_phones WHERE user_id=? AND revision=?',$owner,$data['revision'])->rowCount())
                throw new ApiError(409,'phoneChanged');
            $this->query('DELETE FROM tvs_phone_challenges WHERE user_id=?',$owner);
            return ['removedPhone'=>true];
        });
    }
    public function ownPhone(string $owner):array {
        $state=['number'=>null,'revision'=>null,'enabled'=>$this->smsReady()];
        if (!$this->phoneTable()) return $state;
        $row=$this->query('SELECT sealed,revision FROM tvs_profile_phones WHERE user_id=?',$owner)->fetch(PDO::FETCH_ASSOC);
        if (!$row) return $state;
        $bytes=base64_decode($row['sealed'],true);
        $n=SODIUM_CRYPTO_AEAD_XCHACHA20POLY1305_IETF_NPUBBYTES;
        if (!$bytes||strlen($bytes)<=$n) throw new ApiError(503,'phonePaused');
        $number=sodium_crypto_aead_xchacha20poly1305_ietf_decrypt(substr($bytes,$n),
            $owner.':'.$row['revision'],substr($bytes,0,$n),$this->phoneKey());
        if (!is_string($number)) throw new ApiError(503,'phonePaused');
        return ['number'=>self::mobile($number),'revision'=>$row['revision'],'enabled'=>$state['enabled']];
    }
}
