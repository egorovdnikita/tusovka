<?php
declare(strict_types=1);

trait Participation {
    private function hasTable(string $table):bool {
        return (bool)$this->query("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",$table)->fetchColumn();
    }

    private function changeInterest(array $input,string $meeting,string $viewer):array {
        $liked=$input['liked']??null;
        $public=$input['participate']??false;
        if (!is_bool($liked)||!is_bool($public)) throw new ApiError(400,'fields');
        if (!$liked) {
            // Внешний ключ снимает и публичное участие в той же транзакции.
            $this->query('DELETE FROM tvs_board_reactions WHERE meeting_id=? AND member_id=?',$meeting,$viewer);
            return $this->get($viewer,$meeting);
        }
        $this->query('INSERT INTO tvs_board_reactions(meeting_id,member_id) VALUES(?,?)
            ON CONFLICT DO NOTHING',$meeting,$viewer);
        if ($public) {
            // Старые отклики влияют только на счётчик. Список раскрывает лишь новые подтверждения.
            // Старая версия может по-прежнему писать в исходную таблицу из двух колонок.
            $this->db->exec('CREATE TABLE IF NOT EXISTS tvs_board_participants (
                meeting_id TEXT NOT NULL, member_id TEXT NOT NULL REFERENCES tvs_email_users(id) ON DELETE CASCADE,
                position INTEGER NOT NULL, public_id TEXT NOT NULL, confirmed_at INTEGER NOT NULL, privacy_version TEXT NOT NULL,
                PRIMARY KEY (meeting_id,member_id), UNIQUE(meeting_id,position),
                FOREIGN KEY(meeting_id,member_id) REFERENCES tvs_board_reactions(meeting_id,member_id) ON DELETE CASCADE
            ); CREATE INDEX IF NOT EXISTS participants_by_profile ON tvs_board_participants(public_id)');
            $this->query('INSERT INTO tvs_board_participants(meeting_id,member_id,position,public_id,confirmed_at,privacy_version)
                SELECT ?,?,COALESCE(MAX(position),0)+1,?,?,? FROM tvs_board_participants WHERE meeting_id=?
                ON CONFLICT(meeting_id,member_id) DO NOTHING',
                $meeting,$viewer,$this->accounts->publicId($viewer),time(),Accounts::PRIVACY,$meeting);
        }
        return $this->get($viewer,$meeting);
    }

    private function publicPerson(array $row,string $viewer):array {
        $person=['publicId'=>$this->accounts->publicId($row['id']),'name'=>$row['name'],
            'emoji'=>$row['emoji'],'mine'=>$row['id']===$viewer];
        if (!empty($row['avatar_meeting'])) $person['avatarMeeting']=$row['avatar_meeting'];
        return $person;
    }

    // Для аватара доступна лишь картинка, которую человек сам добавил в открытую встречу.
    private const PUBLIC_PERSON='u.id,u.name,u.emoji,
        (SELECT m.id FROM tvs_board_meetings m WHERE m.owner_id=u.id AND m.starts>?
            AND m.avatar IS NOT NULL ORDER BY m.created DESC,m.id DESC LIMIT 1) AS avatar_meeting';

    private function participants(array $a,string $viewer,string $meeting):array {
        $this->fields($a,['op','id','cursor']);
        $cursor=$a['cursor']??0;
        if (!is_int($cursor)||$cursor<0) throw new ApiError(400,'fields');
        $item=$this->get($viewer,$meeting);
        $out=['participants'=>[],'interest'=>$item['interest'],'liked'=>$item['liked'],
            'anonymous'=>$item['interest'],'next'=>null];
        if (!$item['interest']||!$this->hasTable('tvs_board_participants')) return $out;
        $out['anonymous']-=(int)$this->query('SELECT COUNT(*) FROM tvs_board_participants WHERE meeting_id=?',
            $meeting)->fetchColumn();
        $people='SELECT '.self::PUBLIC_PERSON.',p.position FROM tvs_board_participants p
            JOIN tvs_email_users u ON u.id=p.member_id WHERE p.meeting_id=?';
        $cutoff=time()-1800;
        if (!$cursor&&$item['liked']) {
            $self=$this->query($people.' AND p.member_id=?',$cutoff,$meeting,$viewer)->fetch(PDO::FETCH_ASSOC);
            if ($self) $out['participants'][]=$this->publicPerson($self,$viewer);
        }
        $rows=$this->query($people.' AND p.member_id<>? AND p.position>? ORDER BY p.position LIMIT 31',
            $cutoff,$meeting,$viewer,$cursor);
        foreach ($rows as $row) {
            if (count($out['participants'])===30) {
                $out['next']=$cursor;
                break;
            }
            $out['participants'][]=$this->publicPerson($row,$viewer);
            $cursor=(int)$row['position'];
        }
        return $out;
    }

    private function publicProfile(array $a,string $viewer):array {
        $this->fields($a,['op','publicId']);
        $key=$a['publicId']??null;
        if (!is_string($key)||!preg_match('/^[a-f0-9]{32}$/D',$key)) throw new ApiError(400,'fields');
        $cutoff=time()-1800;
        $member=null;
        if ($this->hasTable('tvs_board_participants')) {
            $member=$this->query('SELECT p.member_id FROM tvs_board_participants p
                JOIN tvs_board_meetings m ON m.id=p.meeting_id WHERE p.public_id=? AND m.starts>? LIMIT 1',
                $key,$cutoff)->fetchColumn();
        }
        // Даже у прежних публикаций есть ссылка на автора. Не создаём каталог всех пользователей.
        if (!$member) {
            $authors=$this->query('SELECT DISTINCT owner_id FROM tvs_board_meetings WHERE starts>?',$cutoff);
            while (($id=$authors->fetchColumn())!==false) {
                if ($this->accounts->publicId($id)===$key) {
                    $member=$id;
                    break;
                }
            }
        }
        if (!$member) throw new ApiError(404,'missing');
        $row=$this->query('SELECT '.self::PUBLIC_PERSON.' FROM tvs_email_users u WHERE u.id=?',$cutoff,$member)
            ->fetch(PDO::FETCH_ASSOC);
        if (!$row) throw new ApiError(404,'missing');
        return $this->publicPerson($row,$viewer);
    }
}
