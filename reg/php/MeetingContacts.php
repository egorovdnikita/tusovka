<?php
declare(strict_types=1);

// Ограничения участника продолжают защищать профиль, список участников и закрытые детали.
trait MeetingContacts {
    private function ownContactMeeting(string $viewer,string $id,array $data):void {
        if (($data['profileId']??null)!==$viewer) throw new ApiError(409,'account');
        if (!$this->query('SELECT 1 FROM tvs_board_meetings WHERE id=? AND owner_id=?',$id,$viewer)->fetchColumn())
            throw new ApiError(404,'missing');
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
}
