<?php
declare(strict_types=1);

trait Rendezvous {
    // Схема появляется только при первой записи. Снятие участия, в том числе при
    // замене встречи, сбрасывает отметку в той же транзакции, что и сам отклик.
    private function arrivalSchema():void {
        $this->db->exec('CREATE TABLE IF NOT EXISTS tvs_board_arrivals (
            meeting_id TEXT NOT NULL REFERENCES tvs_board_meetings(id) ON DELETE CASCADE,
            member_id TEXT NOT NULL REFERENCES tvs_email_users(id) ON DELETE CASCADE,
            arrived INTEGER NOT NULL, PRIMARY KEY(meeting_id,member_id)
        );
        CREATE TRIGGER IF NOT EXISTS clear_departed_arrival AFTER DELETE ON tvs_board_reactions
        WHEN NOT EXISTS (SELECT 1 FROM tvs_board_meetings WHERE id=OLD.meeting_id AND owner_id=OLD.member_id)
        BEGIN
            DELETE FROM tvs_board_arrivals WHERE meeting_id=OLD.meeting_id AND member_id=OLD.member_id;
        END;
        CREATE TRIGGER IF NOT EXISTS clear_stopped_arrivals AFTER UPDATE OF starts ON tvs_board_meetings
        WHEN NEW.starts=0
        BEGIN
            DELETE FROM tvs_board_arrivals WHERE meeting_id=OLD.id;
        END');
    }

    // При следующей записи очищаем только временные отметки завершённых встреч.
    private function clearExpiredArrivals(int $now):void {
        if ($this->hasTable('tvs_board_arrivals')) $this->query('DELETE FROM tvs_board_arrivals
            WHERE NOT EXISTS (SELECT 1 FROM tvs_board_meetings m
                WHERE m.id=tvs_board_arrivals.meeting_id AND m.starts>?)',$now-1800);
    }

    // Завершённые встречи не возвращаются в общую ленту.
    private function pendingFeedback(array $a,string $viewer):array {
        $this->fields($a,['op','profileId']);
        if (!$viewer) throw new ApiError(401,'profile');
        if (($a['profileId']??null)!==$viewer) throw new ApiError(409,'account');
        if (!$this->accounts->contactsEnabled) return [];
        $now=time();
        $member=$this->hasTable('tvs_board_participants')
            ?' OR EXISTS(SELECT 1 FROM tvs_board_participants p WHERE p.meeting_id=m.id AND p.member_id=:me)':'';
        $exclude=$this->hasTable('tvs_board_feedback')
            ?' AND NOT EXISTS(SELECT 1 FROM tvs_board_feedback f WHERE f.meeting_id=m.id AND f.member_id=:me)':'';
        $q=$this->db->prepare("SELECT m.id,m.title,m.owner_id,m.starts FROM tvs_board_meetings m
            WHERE m.starts>:since AND m.starts<=:ended AND (m.owner_id=:me $member) $exclude
            ORDER BY m.starts DESC,m.id");
        $q->execute(['since'=>$now-1800-86400,'ended'=>$now-1800,'me'=>$viewer]);
        $items=[];
        foreach ($q as $row) {
            if (!$this->meetingMember($row['id'],$viewer,$row['owner_id'])) continue;
            $items[]=['id'=>$row['id'],'title'=>$row['title'],'mine'=>$viewer===$row['owner_id'],
                'until'=>(int)$row['starts']+1800+86400];
        }
        return $items;
    }

    private function recordFeedback(array $a,string $id,string $viewer,bool $host,int $now):array {
        $outcome=$a['outcome']??null;
        if (!in_array($outcome,['met','missed','noHost','absent'],true)||
            ($host&&$outcome==='noHost')||!is_bool($a['again']??null)) throw new ApiError(400,'fields');
        $this->db->exec("CREATE TABLE IF NOT EXISTS tvs_board_feedback (
            meeting_id TEXT NOT NULL REFERENCES tvs_board_meetings(id) ON DELETE CASCADE,
            member_id TEXT NOT NULL REFERENCES tvs_email_users(id) ON DELETE CASCADE,
            outcome TEXT NOT NULL CHECK(outcome IN ('met','missed','noHost','absent')),
            again INTEGER NOT NULL CHECK(again IN (0,1)), submitted INTEGER NOT NULL,
            PRIMARY KEY(meeting_id,member_id)
        )");
        $again=(int)$a['again'];
        // Повтор того же запроса после обрыва соединения безопасен. Ответ
        // другого устройства нельзя молча перезаписать или выдать за новый.
        $this->query('INSERT INTO tvs_board_feedback(meeting_id,member_id,outcome,again,submitted)
            VALUES(?,?,?,?,?) ON CONFLICT(meeting_id,member_id) DO NOTHING',$id,$viewer,$outcome,$again,$now);
        if (!$this->query('SELECT 1 FROM tvs_board_feedback WHERE meeting_id=? AND member_id=? AND outcome=? AND again=?',
            $id,$viewer,$outcome,$again)->fetchColumn()) throw new ApiError(409,'feedbackSaved');
        return ['saved'=>true];
    }

    // Не используем карточку из ленты: опрос доступен уже после её исчезновения.
    // Гость, прежний анонимный отклик и скрытая встреча не дают доступа ни к одной операции.
    private function rendezvous(array $a,string $viewer,string $id):array {
        if (!$viewer) throw new ApiError(401,'profile');
        if (!$this->accounts->contactsEnabled) throw new ApiError(403,'forbidden');
        if (($a['profileId']??null)!==$viewer) throw new ApiError(409,'account');
        $op=$a['op'];
        $extra=match ($op) {
            'rendezvous'=>[], 'arrival'=>['here'], 'feedback'=>['outcome','again'],
            default=>throw new ApiError(400,'fields')
        };
        $this->fields($a,['op','id','profileId',...$extra]);
        $row=$this->query('SELECT m.owner_id,m.starts FROM tvs_board_meetings m
            JOIN tvs_email_users u ON u.id=m.owner_id WHERE m.id=? AND m.starts>0',$id)->fetch(PDO::FETCH_ASSOC);
        if (!$row) throw new ApiError(404,'missing');
        $owner=$row['owner_id'];
        $host=$owner===$viewer;
        $members=$this->hasTable('tvs_board_participants');
        $hidden=$this->hasTable('tvs_board_hidden');
        if (!$this->meetingMember($id,$viewer,$owner)) throw new ApiError(403,'forbidden');
        $confirmed='SELECT 1 FROM tvs_board_participants p JOIN tvs_board_reactions r
            ON r.meeting_id=p.meeting_id AND r.member_id=p.member_id';

        $now=time();
        $start=(int)$row['starts'];
        $end=$start+1800;
        if ($op==='feedback') {
            if ($now<$end||$now>=$end+86400) throw new ApiError(404,'missing');
            $this->clearExpiredArrivals($now);
            return $this->recordFeedback($a,$id,$viewer,$host,$now);
        }
        // Блокировка закрывает и статус организатора, и общий знак.
        $blocks=$this->hasTable('tvs_contact_blocks');
        if ($now>=$end||($op==='arrival'&&$now<$start-900)) throw new ApiError(404,'missing');
        if ($op==='arrival') {
            if (!is_bool($a['here']??null)) throw new ApiError(400,'fields');
            $this->clearExpiredArrivals($now);
            $this->arrivalSchema();
            if ($a['here']) $this->query('INSERT INTO tvs_board_arrivals(meeting_id,member_id,arrived)
                VALUES(?,?,?) ON CONFLICT(meeting_id,member_id) DO NOTHING',$id,$viewer,$now);
            else $this->query('DELETE FROM tvs_board_arrivals WHERE meeting_id=? AND member_id=?',$id,$viewer);
        }
        // Домен подписи отделён от публичных идентификаторов профилей (те состоят из hex).
        // Знак нужен для узнавания, ни одна операция не принимает его вместо авторизации.
        $sign=substr($this->accounts->publicId('rendezvous-v1:'.$id),0,6);
        $state=['arrived'=>false,'hostHere'=>false,'othersHere'=>0,'sign'=>$sign,'expires'=>$end*1000];
        if (!$this->hasTable('tvs_board_arrivals')) return $state;
        $present='SELECT 1 FROM tvs_board_arrivals WHERE meeting_id=? AND member_id=?';
        $state['arrived']=(bool)$this->query($present,$id,$viewer)->fetchColumn();
        $state['hostHere']=$host?$state['arrived']:(bool)$this->query($present,$id,$owner)->fetchColumn();
        if ($members) {
            $visible=$hidden?' AND NOT EXISTS(SELECT 1 FROM tvs_board_hidden h
                WHERE h.meeting_id=a.meeting_id AND h.member_id=a.member_id)':'';
            $visible.=' AND NOT EXISTS(SELECT 1 FROM tvs_board_reports r WHERE r.meeting_id=a.meeting_id AND r.member_id=a.member_id)';
            $args=[$id,$viewer,$owner];
            if ($blocks) {
                $visible.=' AND NOT EXISTS(SELECT 1 FROM tvs_contact_blocks b WHERE b.owner_id=? AND b.member_id=a.member_id)';
                $args[]=$owner;
            }
            $state['othersHere']=(int)$this->query('SELECT COUNT(*) FROM tvs_board_arrivals a
                WHERE a.meeting_id=? AND a.member_id<>? AND a.member_id<>? AND EXISTS('.$confirmed.'
                WHERE p.meeting_id=a.meeting_id AND p.member_id=a.member_id)'.$visible,...$args)->fetchColumn();
        }
        return $state;
    }
}
