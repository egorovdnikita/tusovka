<?php
declare(strict_types=1);

trait MeetingContacts {
    // Контакт закреплён за конкретной привязкой. При отвязке разрешение удаляется каскадно.
    private function contactGrant(string $owner,array $data):?string {
        if (!$this->accounts->contactsEnabled) {
            if (array_key_exists('contactConsent',$data)||array_key_exists('contactRevision',$data))
                throw new ApiError(409,'phoneChanged');
            return null;
        }
        $revision=$data['contactRevision']??null;
        if (!is_string($revision)||($data['contactConsent']??null)!==Accounts::PHONE||
            !$this->hasTable('tvs_profile_phones')||
            !$this->query('SELECT 1 FROM tvs_profile_phones WHERE user_id=? AND revision=? AND consent=?',
                $owner,$revision,Accounts::PHONE)->fetchColumn()) throw new ApiError(409,'phoneChanged');
        return $revision;
    }

    // Вызывается только для активных встреч. Автор видит собственный номер в своём профиле.
    private function contactAccess(string $viewer,array &$args):string {
        if (!$viewer||!$this->accounts->contactsEnabled||!$this->hasTable('tvs_board_contacts')||
            !$this->hasTable('tvs_board_participants')) return '0';
        $args[]=$viewer;
        $args[]=Accounts::PHONE;
        $args[]=Accounts::PHONE;
        return 'EXISTS(SELECT 1 FROM tvs_board_contacts c
            JOIN tvs_profile_phones n ON n.user_id=m.owner_id AND n.revision=c.revision
            JOIN tvs_board_participants p ON p.meeting_id=c.meeting_id
            JOIN tvs_board_reactions r ON r.meeting_id=p.meeting_id AND r.member_id=p.member_id
            WHERE c.meeting_id=m.id AND p.member_id=? AND p.member_id<>m.owner_id AND c.consent=? AND n.consent=?)';
    }

    private function contacts(array $data,string $viewer,string $id):array {
        $this->fields($data,['op','id','profileId']);
        if (($data['profileId']??null)!==$viewer) throw new ApiError(409,'account');
        $item=$this->get($viewer,$id);
        if (empty($item['canContact'])) throw new ApiError(403,'forbidden');
        $row=$this->query('SELECT owner_id,starts FROM tvs_board_meetings WHERE id=? AND starts>?',$id,time()-1800)
            ->fetch(PDO::FETCH_ASSOC);
        if (!$row) throw new ApiError(404,'missing');
        $phone=$this->accounts->ownPhone($row['owner_id']);
        if (!$phone['number']) throw new ApiError(403,'forbidden');
        return ['number'=>$phone['number'],'expires'=>((int)$row['starts']+1800)*1000];
    }
}
