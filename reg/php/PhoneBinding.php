<?php
declare(strict_types=1);

// Контакты для связи не подтверждают личность. Вход по-прежнему только по почте.
trait PhoneBinding {
    // Прежние разрешения не дают права на повторное подключение.
    public const PRIOR_CONTACTS=self::CONTACTS;
    public const CONTACTS='__CONTACTS_VERSION__';
    public const V8_CONTACTS='__V8_CONTACTS__';
    public const V9_CONTACTS='__V9_CONTACTS__';
    public const CONTACT_FIELDS=['contactTelegram','contactConsent','contactRevision','telegramProof'];
    private const NO_CONTACTS=['telegram'=>''];

    public function agreementVersion():string {
        return $this->contactsEnabled?'__CONTACTS_AGREEMENT__':self::AGREEMENT;
    }
    public function privacyVersion():string {
        return $this->contactsEnabled?'__CONTACTS_PRIVACY__':self::PRIVACY;
    }
    private function contactsExist():bool {
        return (bool)$this->query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='tvs_private_contacts'")->fetchColumn();
    }
    private function contactSchema():void {
        if ($this->contactsExist()) return;
        $this->db->exec('CREATE TABLE IF NOT EXISTS tvs_private_contacts (
            user_id TEXT PRIMARY KEY NOT NULL REFERENCES tvs_email_users(id) ON DELETE CASCADE,
            revision TEXT NOT NULL, sealed TEXT, consent TEXT, accepted INTEGER);
            CREATE TABLE IF NOT EXISTS tvs_meeting_contacts (
            meeting_id TEXT PRIMARY KEY NOT NULL REFERENCES tvs_board_meetings(id) ON DELETE CASCADE,
            owner_id TEXT NOT NULL REFERENCES tvs_email_users(id) ON DELETE CASCADE,
            sealed TEXT NOT NULL, consent TEXT NOT NULL, accepted INTEGER NOT NULL, wa_tag TEXT, tg_tag TEXT);
            CREATE INDEX IF NOT EXISTS contacts_owner ON tvs_meeting_contacts(owner_id);
            CREATE TABLE IF NOT EXISTS tvs_contact_access (
            viewer_id TEXT NOT NULL REFERENCES tvs_email_users(id) ON DELETE CASCADE,
            owner_id TEXT NOT NULL REFERENCES tvs_email_users(id) ON DELETE CASCADE, day INTEGER NOT NULL,
            PRIMARY KEY(viewer_id,day,owner_id));
            CREATE INDEX IF NOT EXISTS contact_access_days ON tvs_contact_access(day);
            CREATE TABLE IF NOT EXISTS tvs_contact_blocks (
            owner_id TEXT NOT NULL REFERENCES tvs_email_users(id) ON DELETE CASCADE,
            member_id TEXT NOT NULL REFERENCES tvs_email_users(id) ON DELETE CASCADE,
            blocked INTEGER NOT NULL, PRIMARY KEY(owner_id,member_id))');
    }
    public function prepareContactBlocks():void {
        $this->db->exec('CREATE TABLE IF NOT EXISTS tvs_contact_blocks (
            owner_id TEXT NOT NULL REFERENCES tvs_email_users(id) ON DELETE CASCADE,
            member_id TEXT NOT NULL REFERENCES tvs_email_users(id) ON DELETE CASCADE,
            blocked INTEGER NOT NULL, PRIMARY KEY(owner_id,member_id))');
    }
    public function cleanContacts(int $now):void {
        if (!$this->contactsExist()||!$this->query("SELECT 1 FROM pragma_table_info('tvs_private_contacts') WHERE name='revision'")->fetchColumn()) return;
        $this->query('DELETE FROM tvs_contact_access WHERE day<?',intdiv($now+32400,86400)*86400-32400);
        $this->query('DELETE FROM tvs_meeting_contacts WHERE meeting_id IN
            (SELECT id FROM tvs_board_meetings WHERE starts<=?) AND NOT EXISTS
            (SELECT 1 FROM tvs_board_reports r WHERE r.meeting_id=tvs_meeting_contacts.meeting_id)',$now-1800);
        $this->telegramClean($now);
    }
    private function contactKey():string {
        if (!function_exists('sodium_crypto_aead_xchacha20poly1305_ietf_encrypt')||
            !function_exists('sodium_crypto_aead_xchacha20poly1305_ietf_decrypt')) throw new ApiError(503,'unavailable');
        return hash_hkdf('sha256',$this->pepper,32,'tusovka:contacts:v1');
    }
    private function sealContacts(array $fields,string $context):string {
        $key=$this->contactKey();
        $nonce=random_bytes(SODIUM_CRYPTO_AEAD_XCHACHA20POLY1305_IETF_NPUBBYTES);
        $cipher=sodium_crypto_aead_xchacha20poly1305_ietf_encrypt(json_encode($fields,JSON_THROW_ON_ERROR),$context,$nonce,$key);
        return base64_encode($nonce.$cipher);
    }
    private function openContacts(string $sealed,string $context):array {
        $key=$this->contactKey();
        $bytes=base64_decode($sealed,true);
        $n=SODIUM_CRYPTO_AEAD_XCHACHA20POLY1305_IETF_NPUBBYTES;
        if (!$bytes||strlen($bytes)<=$n) throw new ApiError(503,'unavailable');
        $plain=sodium_crypto_aead_xchacha20poly1305_ietf_decrypt(substr($bytes,$n),$context,substr($bytes,0,$n),$key);
        if (!is_string($plain)) throw new ApiError(503,'unavailable');
        $fields=json_decode($plain,true,3,JSON_THROW_ON_ERROR);
        if (!is_array($fields)) throw new ApiError(503,'unavailable');
        return $fields;
    }

    public static function contactValues(array $data):array {
        $tg=$data['contactTelegram']??null;
        if ($tg!==''&&!TelegramBot::validName($tg)) throw new ApiError(400,'telegram');
        if ($tg!==''&&($data['contactConsent']??null)!==self::CONTACTS) throw new ApiError(422,'consent');
        return ['telegram'=>$tg];
    }
    private function privateContactRow(string $owner):?array {
        if (!$this->contactsExist()) return null;
        return $this->query('SELECT revision,sealed,consent FROM tvs_private_contacts WHERE user_id=?',$owner)->fetch(PDO::FETCH_ASSOC)?:null;
    }
    public function ownContacts(string $owner):array {
        $row=$this->privateContactRow($owner);
        if (!empty($row['sealed'])&&!in_array($row['consent'],[self::CONTACTS,self::PRIOR_CONTACTS],true)) return self::NO_CONTACTS+['revision'=>null];
        $fields=!empty($row['sealed'])?$this->openContacts($row['sealed'],'profile:'.$owner.':'.$row['revision'].':'.$row['consent']):self::NO_CONTACTS;
        return ['telegram'=>$fields['telegram'],'revision'=>$row['revision']??null];
    }
    public function exportPreviousContact(string $owner):?array {
        $row=$this->privateContactRow($owner);
        if (empty($row['sealed'])||in_array($row['consent'],[self::CONTACTS,self::PRIOR_CONTACTS],true)) return null;
        return $this->openContacts($row['sealed'],'profile:'.$owner.':'.$row['revision'].':'.$row['consent']);
    }
    private function withContacts(array $result):array {
        if ($this->contactsEnabled) {
            $result['contactsEnabled']=true;
            $result['telegramAvailable']=$this->telegramAvailable()&&(!$this->bot->pilot||!empty($result['user']['moderator']));
            if (isset($result['user']['id'])&&($result['telegramAvailable']||$this->contactsExist())) {
                $contacts=$this->ownContacts($result['user']['id']);
                if ($result['telegramAvailable']||$contacts['telegram']!=='') $result['contacts']=$contacts;
            }
        }
        return $result;
    }
    private function writeProfileContacts(string $owner,array $before,array $values):void {
        if ($values===array_intersect_key($before,self::NO_CONTACTS)) return;
        $this->contactSchema();
        $revision=bin2hex(random_bytes(16));
        $sealed=$values===self::NO_CONTACTS?null:$this->sealContacts($values,'profile:'.$owner.':'.$revision.':'.self::CONTACTS);
        $this->query('INSERT INTO tvs_private_contacts(user_id,revision,sealed,consent,accepted) VALUES(?,?,?,?,?)
            ON CONFLICT(user_id) DO UPDATE SET revision=excluded.revision,sealed=excluded.sealed,
                consent=excluded.consent,accepted=excluded.accepted',
            $owner,$revision,$sealed,$sealed?self::CONTACTS:null,$sealed?time():null);
    }
    private function changeProfileContacts(string $owner,array $data,string $token=''):void {
        if (!array_intersect(array_keys($data),self::CONTACT_FIELDS)) return;
        if (!$this->contactsEnabled||$token==='') throw new ApiError(409,'contactsChanged');
        $values=self::contactValues($data);
        $before=$this->ownContacts($owner);
        if (($data['contactRevision']??null)!==$before['revision']) throw new ApiError(409,'contactsChanged');
        if ($values['telegram']==='') $this->unlinkTelegram($owner);
        else $this->confirmTelegram($owner,$token,$values['telegram'],$data['telegramProof']??null,true,true);
        $this->writeProfileContacts($owner,$before,$values);
    }
    private function telegramSaveApproval(string $token,string $owner,string $proof):string {
        return $this->digest('telegram-save-email-v1',implode(':',[$token,$owner,$proof,self::CONTACTS]));
    }
    // Успешный код почты даёт разрешение на один действующий запрос Telegram.
    // До публикации ни профиль, ни контакт встречи не меняются.
    private function approveTelegramSave(string $token,array $data):array {
        if (!$this->telegramAvailable()) throw new ApiError(503,'telegramUnavailable');
        $owner=$data['editProfileId'];
        $this->requireTelegramOwner($token,$owner);
        if (($data['contactConsent']??null)!==self::CONTACTS) throw new ApiError(422,'consent');
        $proof=$data['telegramProof']??null;
        if (!is_string($proof)||!preg_match('/^[0-9a-f]{64}$/D',$proof)||!$this->telegramExists()||
            !$this->query('SELECT 1 FROM tvs_telegram_challenges WHERE owner_id=? AND session_tag=? AND proof_tag=?
                AND expires>? AND consent=?',$owner,$this->digest('session',$token),$this->digest('telegram-proof',$proof),
                time(),self::CONTACTS)->fetchColumn()) throw new ApiError(409,'telegramExpired');
        return ['telegramSaveApproval'=>$this->telegramSaveApproval($token,$owner,$proof)];
    }
    public function shareContacts(string $owner,string $meeting,array $grant,int $now,string $token):void {
        $before=$this->ownContacts($owner);
        if ($grant['revision']!==$before['revision']) throw new ApiError(409,'contactsChanged');
        $fields=$grant['fields'];
        if ($before['telegram']!==''&&$before['telegram']!==$fields['telegram']) throw new ApiError(409,'contactsChanged');
        if ($grant['save']&&$before['telegram']===''&&(!is_string($grant['proof'])||!is_string($grant['approval']??null)||
            !hash_equals($this->telegramSaveApproval($token,$owner,$grant['proof']),$grant['approval'])))
            throw new ApiError(409,'telegramSaveCode');
        $tag=$this->confirmTelegram($owner,$token,$fields['telegram'],$grant['proof'],$grant['save'],false);
        if ($grant['save']) $this->writeProfileContacts($owner,$before,$fields);
        $sealed=$this->sealContacts($fields,'meeting:'.$owner.':'.$meeting.':'.self::CONTACTS);
        $this->query('INSERT INTO tvs_meeting_contacts(meeting_id,owner_id,sealed,consent,accepted,tg_tag)
            VALUES(?,?,?,?,?,?)',$meeting,$owner,$sealed,self::CONTACTS,$now,$tag);
        $this->resetTelegramBadges();
    }
    public function readSharedContacts(array $row):array {
        return $this->openContacts($row['sealed'],'meeting:'.$row['owner_id'].':'.$row['meeting_id'].':'.$row['consent']);
    }
    // Идентификатор годится только для конкретной строки в списке одной встречи.
    public function contactBlockId(string $meeting,string $member,int $position,int $blocked=0):string {
        return $position.'.'.$this->digest('block:'.$meeting.':'.$position.($blocked?':restore:'.$blocked:''),$member);
    }
}
