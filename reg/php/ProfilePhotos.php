<?php
declare(strict_types=1);

// Фото владельца хранится отдельно от аватара, уже переданного с конкретной встречей.
trait ProfilePhotos {
    public function photo(string $id):array {
        if (!$this->query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='tvs_profile_photos'")->fetchColumn()) return [];
        $row=$this->query('SELECT jpeg,revision,accepted_at,privacy_version FROM tvs_profile_photos WHERE user_id=?',$id)->fetch(PDO::FETCH_ASSOC);
        if (!$row) return [];
        $result=['photoRevision'=>(int)$row['revision']];
        if ($row['jpeg']!==null) $result+=['photo'=>'data:image/jpeg;base64,'.base64_encode($row['jpeg']),
            'syncedPhoto'=>true,'photoAcceptedAt'=>(int)$row['accepted_at'],'photoPrivacy'=>$row['privacy_version']];
        return $result;
    }

    private function changePhoto(string $id,array $data):void {
        if (!array_intersect(['syncPhoto','profilePhoto','photoRevision','photoPrivacy'],array_keys($data))) return;
        $save=$data['syncPhoto']??null;
        if (!is_bool($save)||!is_int($data['photoRevision']??null)) throw new ApiError(400,'image');
        $old=$this->photo($id);
        if ($data['photoRevision']!==($old['photoRevision']??0)) throw new ApiError(409,'changed');
        $jpeg=null;
        if ($save) {
            if (($data['photoPrivacy']??null)!==self::PRIVACY) throw new ApiError(422,'consent');
            $image=$data['profilePhoto']??null;
            $prefix='data:image/jpeg;base64,';
            if (!is_string($image)||strlen($image)>180000||!str_starts_with($image,$prefix)) throw new ApiError(400,'image');
            $jpeg=base64_decode(substr($image,strlen($prefix)),true);
            $info=$jpeg?@getimagesizefromstring($jpeg):false;
            if (!$info||$info[0]!==256||$info[1]!==256||$info[2]!==IMAGETYPE_JPEG||!str_ends_with($jpeg,"\xff\xd9"))
                throw new ApiError(400,'image');
        } elseif (isset($data['profilePhoto'])||isset($data['photoPrivacy'])) throw new ApiError(400,'image');
        // Версия после удаления не даёт старой вкладке вернуть прежний снимок.
        $this->db->exec('CREATE TABLE IF NOT EXISTS tvs_profile_photos (
            user_id TEXT PRIMARY KEY NOT NULL REFERENCES tvs_email_users(id) ON DELETE CASCADE,
            jpeg BLOB, revision INTEGER NOT NULL, accepted_at INTEGER, privacy_version TEXT
        )');
        $this->query('INSERT INTO tvs_profile_photos VALUES (?,CAST(? AS BLOB),?,?,?)
            ON CONFLICT(user_id) DO UPDATE SET jpeg=excluded.jpeg,revision=excluded.revision,
            accepted_at=excluded.accepted_at,privacy_version=excluded.privacy_version',
            $id,$jpeg,$data['photoRevision']+1,$save?time():null,$save?self::PRIVACY:null);
    }
}
