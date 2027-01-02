<?php
declare(strict_types=1);

trait MeetingContacts {
    // Согласие профиля не означает согласия на выдачу в каждой следующей встрече.
    private function contactGrant(string $owner,array $data):?array {
        if (!array_intersect(array_keys($data),[...Accounts::CONTACT_FIELDS,'saveTelegram','telegramSaveApproval'])) return null;
        if (!$this->accounts->contactsEnabled) throw new ApiError(409,'contactsChanged');
        $values=Accounts::contactValues($data);
        $save=$data['saveTelegram']??false;
        if ($values['telegram']===''||!is_bool($save)) throw new ApiError(400,'fields');
        return ['fields'=>$values,'save'=>$save,'proof'=>$data['telegramProof']??null,
            'approval'=>$data['telegramSaveApproval']??null,'revision'=>$data['contactRevision']??null];
    }
    private function storeContactGrant(string $owner,string $meeting,?array $grant,int $now,string $token):void {
        if ($grant!==null) $this->accounts->shareContacts($owner,$meeting,$grant,$now,$token);
    }
    // Повтор не изменяет ни карточку, ни контакты профиля, даже если клиент повторил
    // старую ревизию после обрыва ответа. Отозванные сведения он вернуть не может.
    private function sameContactGrant(string $owner,string $meeting,array $data):bool {
        $row=$this->hasTable('tvs_meeting_contacts')?$this->query('SELECT * FROM tvs_meeting_contacts
            WHERE meeting_id=? AND owner_id=?',$meeting,$owner)->fetch(PDO::FETCH_ASSOC):null;
        $grant=$this->contactGrant($owner,$data);
        if (!$row||!$grant) return !$row&&!$grant;
        return in_array($row['consent'],[Accounts::CONTACTS,Accounts::PRIOR_CONTACTS],true)&&$this->accounts->readSharedContacts($row)===$grant['fields'];
    }

    // В ленту и карточку попадает только признак доступа. Скрытие и жалоба
    // не могут стать способом получить контакт после выхода из встречи.
    private function contactAccess(string $viewer,array &$args):string {
        if (!$viewer||!$this->accounts->telegramAvailable()||!$this->hasTable('tvs_telegram_links')||!$this->hasTable('tvs_meeting_contacts')||
            !$this->hasTable('tvs_board_participants')) return '0';
        // Сохраняем только проверенные привязки с прежней и текущей версией условий.
        array_push($args,Accounts::CONTACTS,Accounts::PRIOR_CONTACTS,$viewer,Accounts::CONTACTS,Accounts::PRIOR_CONTACTS);
        return 'EXISTS(SELECT 1 FROM tvs_meeting_contacts c
            JOIN tvs_telegram_links l ON l.user_id=c.owner_id AND l.identity=c.tg_tag AND l.consent IN (?,?)
            JOIN tvs_board_participants p ON p.meeting_id=c.meeting_id
            JOIN tvs_board_reactions r ON r.meeting_id=p.meeting_id AND r.member_id=p.member_id
            WHERE c.meeting_id=m.id AND c.owner_id=m.owner_id AND p.member_id=? AND p.member_id<>m.owner_id
            AND c.consent IN (?,?) AND NOT EXISTS(SELECT 1 FROM tvs_contact_blocks b
                WHERE b.owner_id=m.owner_id AND b.member_id=p.member_id)
            AND NOT EXISTS(SELECT 1 FROM tvs_board_reports t WHERE t.meeting_id=m.id AND t.member_id=p.member_id))';
    }
    private function canRevokeContacts(string $viewer,string $meeting):bool {
        return $this->hasTable('tvs_meeting_contacts')&&(bool)$this->query(
            'SELECT 1 FROM tvs_meeting_contacts WHERE meeting_id=? AND owner_id=? AND consent IN (?,?)',$meeting,$viewer,Accounts::CONTACTS,Accounts::PRIOR_CONTACTS)->fetchColumn();
    }
    private function purgeClosedContacts():void {
        $this->accounts->cleanContacts(time());
    }

    // Только успешная выдача. Счётчик не связан каскадом с откликами,
    // поэтому отказ, замена, повторный вход и другой браузер его не обнуляют.
    private function checkContactLimit(string $viewer,string $owner,int $now,bool $record):void {
        $day=intdiv($now+self::YAKUTSK_OFFSET,86400)*86400-self::YAKUTSK_OFFSET;
        if ($record) $this->query('DELETE FROM tvs_contact_access WHERE day<?',$day);
        $row=$this->query('SELECT COUNT(*) AS total,MAX(owner_id=?) AS seen FROM tvs_contact_access
            WHERE viewer_id=? AND day=?',$owner,$viewer,$day)->fetch(PDO::FETCH_ASSOC);
        if ($row['seen']) return;
        if ($row['total']>=2) throw new ApiError(429,'contactLimit',$day+86400-$now);
        if ($record) $this->query('INSERT INTO tvs_contact_access(viewer_id,owner_id,day) VALUES(?,?,?)',$viewer,$owner,$day);
    }
    private function accessRow(array $data,string $viewer,string $id):array {
        $this->fields($data,['op','id','profileId']);
        if (($data['profileId']??null)!==$viewer) throw new ApiError(409,'account');
        $item=$this->get($viewer,$id);
        if (empty($item['canContact'])) throw new ApiError(403,'forbidden');
        $now=time();
        $row=$this->query('SELECT c.*,m.starts FROM tvs_meeting_contacts c JOIN tvs_board_meetings m
            ON m.id=c.meeting_id AND m.owner_id=c.owner_id WHERE m.id=? AND m.starts>? AND c.consent IN (?,?)',
            $id,$now-1800,Accounts::CONTACTS,Accounts::PRIOR_CONTACTS)->fetch(PDO::FETCH_ASSOC);
        if (!$row) throw new ApiError(404,'missing');
        return $row;
    }
    private function contacts(array $data,string $viewer,string $id,?string $receipt):array {
        $row=$this->accessRow($data,$viewer,$id);
        if (!$receipt||!$this->accounts->sameTelegramLink($row['owner_id'],$receipt)) throw new ApiError(409,'contactsChanged');
        $this->checkContactLimit($viewer,$row['owner_id'],time(),record:true);
        $fields=$this->accounts->readSharedContacts($row);
        return ['telegram'=>$fields['telegram'],'expires'=>((int)$row['starts']+1800)*1000];
    }

    private function ownContactMeeting(string $viewer,string $id,array $data):void {
        if (($data['profileId']??null)!==$viewer) throw new ApiError(409,'account');
        if (!$this->query('SELECT 1 FROM tvs_board_meetings WHERE id=? AND owner_id=?',$id,$viewer)->fetchColumn())
            throw new ApiError(404,'missing');
    }
    // После отзыва старая вкладка не может повторно использовать прежнее подтверждение.
    private function visibilityVersion(string $meeting):string {
        if (!$this->hasTable('tvs_contact_visibility')) return 'initial';
        return $this->query('SELECT revision FROM tvs_contact_visibility WHERE meeting_id=?',$meeting)->fetchColumn()?:'initial';
    }
    private function showContacts(array $data,string $viewer,string $id,string $token):array {
        $this->fields($data,['op','id','profileId','visibilityVersion','contactTelegram','contactRevision','contactConsent','telegramProof']);
        $this->ownContactMeeting($viewer,$id,$data);
        if (!$this->accounts->contactsEnabled) throw new ApiError(503,'paused');
        if (!$this->query('SELECT 1 FROM tvs_board_meetings WHERE id=? AND starts>?',$id,time()-1800)->fetchColumn())
            throw new ApiError(404,'missing');
        if (($data['visibilityVersion']??null)!==$this->visibilityVersion($id)||$this->canRevokeContacts($viewer,$id))
            throw new ApiError(409,'contactsChanged');
        $grant=$this->contactGrant($viewer,$data);
        if (!$grant) throw new ApiError(422,'consent');
        // Без действующего согласия прежние ручные записи не используются.
        if ($this->hasTable('tvs_meeting_contacts'))
            $this->query('DELETE FROM tvs_meeting_contacts WHERE meeting_id=? AND owner_id=? AND consent NOT IN (?,?)',$id,$viewer,Accounts::CONTACTS,Accounts::PRIOR_CONTACTS);
        $this->storeContactGrant($viewer,$id,$grant,time(),$token);
        return ['shared'=>true];
    }
    private function revokeContacts(array $data,string $viewer,string $id):array {
        $this->fields($data,['op','id','profileId']);
        $this->ownContactMeeting($viewer,$id,$data);
        if ($this->hasTable('tvs_meeting_contacts')&&$this->query(
            'DELETE FROM tvs_meeting_contacts WHERE meeting_id=? AND owner_id=?',$id,$viewer)->rowCount()) {
            $this->db->exec('CREATE TABLE IF NOT EXISTS tvs_contact_visibility (
                meeting_id TEXT PRIMARY KEY REFERENCES tvs_board_meetings(id) ON DELETE CASCADE, revision TEXT NOT NULL)');
            $this->query('INSERT OR REPLACE INTO tvs_contact_visibility VALUES(?,?)',$id,bin2hex(random_bytes(16)));
        }
        $this->accounts->cleanContacts(time());
        return ['revoked'=>true];
    }
    private function blockContacts(array $data,string $viewer,string $id):array {
        $this->fields($data,['op','id','profileId','member']);
        $this->ownContactMeeting($viewer,$id,$data);
        $key=$data['member']??null;
        if (!is_string($key)||!preg_match('/^([1-9][0-9]{0,17})[.][0-9a-f]{64}$/D',$key,$m))
            throw new ApiError(400,'fields');
        $restore=$data['op']==='unblockContacts';
        if (!$this->accounts->contactsEnabled||!$this->hasTable('tvs_board_participants'))
            throw new ApiError(404,'missing');
        $member=$this->query('SELECT p.member_id FROM tvs_board_participants p JOIN tvs_board_meetings m
            ON m.id=p.meeting_id WHERE p.meeting_id=? AND p.position=? AND m.starts>?',$id,$m[1],time()-1800)->fetchColumn();
        if (!$member||$member===$viewer) throw new ApiError(409,'staleInterest');
        $this->accounts->prepareContactBlocks();
        $blocked=$this->query('SELECT blocked FROM tvs_contact_blocks WHERE owner_id=? AND member_id=?',$viewer,$member)->fetchColumn();
        if ($restore!==($blocked!==false)||!hash_equals($this->accounts->contactBlockId($id,$member,(int)$m[1],(int)$blocked),$key))
            throw new ApiError(409,'staleInterest');
        if ($restore) {
            $this->query('DELETE FROM tvs_contact_blocks WHERE owner_id=? AND member_id=?',$viewer,$member);
            return ['unblocked'=>true];
        }
        $this->query('INSERT INTO tvs_contact_blocks(owner_id,member_id,blocked) VALUES(?,?,?) ON CONFLICT DO NOTHING',
            $viewer,$member,(int)(microtime(true)*1000000));
        return ['blocked'=>true];
    }
    private function contactExport(string $owner):array {
        $out=['contacts'=>$this->accounts->ownContacts($owner),'shared'=>[]];
        $legacy=$this->accounts->exportPreviousContact($owner);
        if ($legacy) $out['previousContacts']=$legacy;
        if (!$this->hasTable('tvs_meeting_contacts')) return $out;
        $rows=$this->query('SELECT c.* FROM tvs_meeting_contacts c JOIN tvs_board_meetings m
            ON m.id=c.meeting_id AND m.owner_id=c.owner_id WHERE c.owner_id=? AND m.starts>? ORDER BY c.accepted',
            $owner,time()-1800);
        foreach ($rows as $row) $out['shared'][]=$this->accounts->readSharedContacts($row)+
            ['id'=>$row['meeting_id'],'accepted'=>(int)$row['accepted'],'consent'=>$row['consent']];
        return $out;
    }
}
