<?php
declare(strict_types=1);

// Фото владельца хранится отдельно от аватара, уже переданного с конкретной встречей.
trait ProfilePhotos {
    // Редакция из 97446d0 действительна только для уже разрешённого снимка.
    private const PREVIOUS_AVATAR = '9a5a207ba5fe53ee0cccd3a075c177ec2cb4488916b27fece328a645a3819fea';

    private function hasAvatarConsents():bool {
        return (bool)$this->query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='tvs_avatar_consents'")->fetchColumn();
    }

    // В том числе после отката PHP: прежний обработчик мог заменить снимок,
    // ничего не зная об отдельной таблице разрешений.
    private function avatarConsent(string $id,int $revision):?array {
        if (!$this->hasAvatarConsents()) return null;
        $row=$this->query('SELECT a.avatar_version,a.accepted_at FROM tvs_avatar_consents a
            JOIN tvs_profile_photos p ON p.user_id=a.user_id AND p.revision=a.photo_revision
            WHERE a.user_id=? AND a.photo_revision=? AND a.avatar_version IN (?,?,?,?,?,?) AND p.jpeg IS NOT NULL',
            $id,$revision,self::AVATAR,self::V17_AVATAR,self::PREVIOUS_SHARED_AVATAR,'__V13_AVATAR__','__V12_AVATAR__',self::PREVIOUS_AVATAR)->fetch(PDO::FETCH_ASSOC);
        return $row?['publicPhoto'=>true,'avatarConsent'=>$row['avatar_version'],'avatarAcceptedAt'=>(int)$row['accepted_at']]:null;
    }

    public function avatarAcceptedAt(string $id,int $revision):?int {
        return $this->avatarConsent($id,$revision)['avatarAcceptedAt']??null;
    }

    public function photo(string $id):array {
        if (!$this->query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='tvs_profile_photos'")->fetchColumn()) return [];
        $row=$this->query('SELECT jpeg,revision,accepted_at,privacy_version FROM tvs_profile_photos WHERE user_id=?',$id)->fetch(PDO::FETCH_ASSOC);
        if (!$row) return [];
        $result=['photoRevision'=>(int)$row['revision']];
        if ($row['jpeg']!==null) {
            $result+=['photo'=>'data:image/jpeg;base64,'.base64_encode($row['jpeg']),
                'syncedPhoto'=>true,'photoAcceptedAt'=>(int)$row['accepted_at'],'photoPrivacy'=>$row['privacy_version']];
            $result+=$this->avatarConsent($id,$result['photoRevision'])??[];
        }
        return $result;
    }

    private function changePhoto(string $id,array $data):void {
        if (!array_intersect(['syncPhoto','profilePhoto','photoRevision','photoPrivacy','avatarConsent'],array_keys($data))) return;
        $save=$data['syncPhoto']??null;
        if (!is_bool($save)||!is_int($data['photoRevision']??null)) throw new ApiError(400,'image');
        $public=array_key_exists('avatarConsent',$data);
        if ($public&&(!$save||$data['avatarConsent']!==self::AVATAR)) throw new ApiError(422,'consent');
        $old=$this->photo($id);
        if ($data['photoRevision']!==($old['photoRevision']??0)) throw new ApiError(409,'changed');
        $jpeg=null;
        if ($save) {
            if (($data['photoPrivacy']??null)!==$this->privacyVersion()) throw new ApiError(422,'consent');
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
        $revision=$data['photoRevision']+1;
        $now=time();
        $this->query('INSERT INTO tvs_profile_photos VALUES (?,CAST(? AS BLOB),?,?,?)
            ON CONFLICT(user_id) DO UPDATE SET jpeg=excluded.jpeg,revision=excluded.revision,
            accepted_at=excluded.accepted_at,privacy_version=excluded.privacy_version',
            $id,$jpeg,$revision,$save?$now:null,$save?$this->privacyVersion():null);
        // Отзыв при замене или удалении. Не копируем фото, после удаления профиля история исчезает.
        if (isset($old['avatarConsent'])) {
            $this->db->exec('CREATE TABLE IF NOT EXISTS tvs_avatar_revocations (
                user_id TEXT NOT NULL REFERENCES tvs_email_users(id) ON DELETE CASCADE,
                photo_revision INTEGER NOT NULL, avatar_version TEXT NOT NULL,
                accepted_at INTEGER NOT NULL, revoked_at INTEGER NOT NULL,
                PRIMARY KEY(user_id,photo_revision)
            )');
            $this->query('INSERT INTO tvs_avatar_revocations VALUES(?,?,?,?,?)',
                $id,$old['photoRevision'],$old['avatarConsent'],$old['avatarAcceptedAt'],$now);
        }
        // Не расширяем tvs_profile_photos: прежний PHP вставляет в неё ровно пять значений.
        // Изменение фото и разрешения фиксируется в одной транзакции профиля.
        if ($public) {
            $this->db->exec('CREATE TABLE IF NOT EXISTS tvs_avatar_consents (
                user_id TEXT PRIMARY KEY NOT NULL REFERENCES tvs_profile_photos(user_id) ON DELETE CASCADE,
                photo_revision INTEGER NOT NULL, avatar_version TEXT NOT NULL, accepted_at INTEGER NOT NULL
            )');
            $this->query('INSERT INTO tvs_avatar_consents (user_id,photo_revision,avatar_version,accepted_at)
                VALUES (?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET photo_revision=excluded.photo_revision,
                avatar_version=excluded.avatar_version,accepted_at=excluded.accepted_at',
                $id,$revision,self::AVATAR,$now);
        } elseif ($this->hasAvatarConsents()) {
            $this->query('DELETE FROM tvs_avatar_consents WHERE user_id=?',$id);
        }
    }
}
