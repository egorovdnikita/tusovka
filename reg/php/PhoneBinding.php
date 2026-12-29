<?php
declare(strict_types=1);

// Контакты для связи не подтверждают личность. Вход по-прежнему только по почте.
trait PhoneBinding {
    public const CONTACTS='__CONTACTS_VERSION__';
    public const V8_CONTACTS='__V8_CONTACTS__';
    public const CONTACT_FIELDS=['contactWhatsapp','contactTelegram','contactConsent','contactRevision'];
    private const NO_CONTACTS=['whatsapp'=>'','telegram'=>''];

    public function agreementVersion():string {
        if ($this->previousDocuments) return '__V8_AGREEMENT__';
        return $this->contactsEnabled?'__CONTACTS_AGREEMENT__':self::AGREEMENT;
    }
    public function privacyVersion():string {
        if ($this->previousDocuments) return '__V8_PRIVACY__';
        return $this->contactsEnabled?'__CONTACTS_PRIVACY__':self::PRIVACY;
    }
    public function contactVersion():string {
        return $this->previousDocuments?self::V8_CONTACTS:self::CONTACTS;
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
    public function cleanContacts(int $now):void {
        if (!$this->contactsExist()) return;
        $this->query('DELETE FROM tvs_contact_access WHERE day<?',intdiv($now+32400,86400)*86400-32400);
        $this->query('DELETE FROM tvs_meeting_contacts WHERE meeting_id IN
            (SELECT id FROM tvs_board_meetings WHERE starts<=?)',$now-1800);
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
        return ['whatsapp'=>$fields['whatsapp'],'telegram'=>$fields['telegram']];
    }

    // Не принимаем произвольные URL, схемы или HTML. Участник получает только значения полей.
    public function contactValues(array $data):array {
        $wa=$data['contactWhatsapp']??null;
        $tg=$data['contactTelegram']??null;
        if (!is_string($wa)||($wa!==''&&!preg_match('/^\+[1-9][0-9]{7,14}$/D',$wa)))
            throw new ApiError(400,'whatsapp');
        if (!is_string($tg)||($tg!==''&&!preg_match('/^@?[a-zA-Z][a-zA-Z0-9_]{4,31}$/D',$tg)))
            throw new ApiError(400,'telegram');
        if (($wa!==''||$tg!=='')&&($data['contactConsent']??null)!==$this->contactVersion())
            throw new ApiError(422,'consent');
        return ['whatsapp'=>$wa,'telegram'=>ltrim($tg,'@')];
    }
    public function ownContacts(string $owner):array {
        $row=$this->contactsExist()?$this->query('SELECT revision,sealed,consent FROM tvs_private_contacts WHERE user_id=?',
            $owner)->fetch(PDO::FETCH_ASSOC):null;
        $fields=!empty($row['sealed'])?$this->openContacts($row['sealed'],'profile:'.$owner.':'.$row['revision'].':'.$row['consent']):self::NO_CONTACTS;
        return $fields+['revision'=>$row['revision']??null];
    }
    private function withContacts(array $result):array {
        if ($this->contactsEnabled) {
            $result['contactsEnabled']=true;
            if ($this->previousDocuments) $result['previousDocuments']=true;
            if (isset($result['user']['id'])) $result['contacts']=$this->ownContacts($result['user']['id']);
        }
        return $result;
    }
    private function contactTag(string $owner,string $channel,string $value):?string {
        return $value===''?null:$this->digest('contact:'.$owner.':'.$channel,$value);
    }
    // При изменении профиля прежний контакт не подменяется в уже созданных встречах.
    private function writeProfileContacts(string $owner,array $before,array $values):void {
        if ($values===array_intersect_key($before,self::NO_CONTACTS)) return;
        $this->contactSchema();
        foreach (['whatsapp'=>'wa_tag','telegram'=>'tg_tag'] as $name=>$column) {
            if ($before[$name]!==''&&$before[$name]!==$values[$name]) {
                $this->query("DELETE FROM tvs_meeting_contacts WHERE owner_id=? AND $column=?",
                    $owner,$this->contactTag($owner,$name,$before[$name]));
            }
        }
        // Даже при очистке сохраняем непрозрачную ревизию: старая вкладка не вернёт удалённое.
        $revision=bin2hex(random_bytes(16));
        $sealed=$values===self::NO_CONTACTS?null:$this->sealContacts($values,'profile:'.$owner.':'.$revision.':'.$this->contactVersion());
        $this->query('INSERT INTO tvs_private_contacts(user_id,revision,sealed,consent,accepted) VALUES(?,?,?,?,?)
            ON CONFLICT(user_id) DO UPDATE SET revision=excluded.revision,sealed=excluded.sealed,
                consent=excluded.consent,accepted=excluded.accepted',
            $owner,$revision,$sealed,$sealed?$this->contactVersion():null,$sealed?time():null);
    }
    private function changeProfileContacts(string $owner,array $data):void {
        if (!array_intersect(array_keys($data),self::CONTACT_FIELDS)) return;
        if (!$this->contactsEnabled) throw new ApiError(409,'contactsChanged');
        $values=$this->contactValues($data);
        $before=$this->ownContacts($owner);
        if (($data['contactRevision']??null)!==$before['revision']) throw new ApiError(409,'contactsChanged');
        $this->writeProfileContacts($owner,$before,$values);
    }
    // Публикация может заполнить пустое поле профиля. Смена ранее сохранённого
    // значения проходит только через редактирование с подтверждением почты.
    public function shareContacts(string $owner,string $meeting,array $grant,int $now):void {
        $before=$this->ownContacts($owner);
        if ($grant['revision']!==$before['revision']) throw new ApiError(409,'contactsChanged');
        $profile=array_intersect_key($before,self::NO_CONTACTS);
        $fields=$grant['fields'];
        foreach ($grant['save'] as $channel=>$save) {
            if (!$save) continue;
            if ($fields[$channel]==='') throw new ApiError(400,'fields');
            if ($profile[$channel]!==''&&$profile[$channel]!==$fields[$channel]) throw new ApiError(409,'contactsChanged');
            $profile[$channel]=$fields[$channel];
        }
        $this->contactSchema();
        $this->writeProfileContacts($owner,$before,$profile);
        $sealed=$this->sealContacts($fields,'meeting:'.$owner.':'.$meeting.':'.$this->contactVersion());
        $this->query('INSERT INTO tvs_meeting_contacts(meeting_id,owner_id,sealed,consent,accepted,wa_tag,tg_tag)
            VALUES(?,?,?,?,?,?,?)',$meeting,$owner,$sealed,$this->contactVersion(),$now,
            $this->contactTag($owner,'whatsapp',$fields['whatsapp']),$this->contactTag($owner,'telegram',$fields['telegram']));
    }
    public function readSharedContacts(array $row):array {
        return $this->openContacts($row['sealed'],'meeting:'.$row['owner_id'].':'.$row['meeting_id'].':'.$row['consent']);
    }
    // Идентификатор годится только для конкретной строки в списке одной встречи.
    public function contactBlockId(string $meeting,string $member,int $position):string {
        return $position.'.'.$this->digest('block:'.$meeting.':'.$position,$member);
    }
}
