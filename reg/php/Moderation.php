<?php
declare(strict_types=1);

trait Moderation {
    private const AGE_REASON='Пользователю нет 18 лет';
    // Дополняем прежнюю схему без переноса или изменения старых жалоб.
    private function reviewSchema():void {
        $this->db->exec('CREATE TABLE IF NOT EXISTS tvs_board_decisions (
            report_id INTEGER PRIMARY KEY REFERENCES tvs_board_reports(id) ON DELETE CASCADE,
            verdict TEXT NOT NULL CHECK (verdict IN (\'hide\',\'keep\',\'closed\')),
            decided INTEGER NOT NULL,
            reviewer TEXT REFERENCES tvs_email_users(id) ON DELETE SET NULL
        );
        CREATE INDEX IF NOT EXISTS reports_by_member ON tvs_board_reports(member_id,created);
        CREATE TABLE IF NOT EXISTS tvs_report_counter (
            singleton INTEGER PRIMARY KEY CHECK (singleton=1), last_id INTEGER NOT NULL
        )');
    }

    // Восстановление в своей ленте не отзывает обращение и не отменяет решения модератора.
    private function hideReported(string $meeting,string $viewer):void {
        $this->db->exec('CREATE TABLE IF NOT EXISTS tvs_board_hidden (
            meeting_id TEXT NOT NULL REFERENCES tvs_board_meetings(id) ON DELETE CASCADE,
            member_id TEXT NOT NULL REFERENCES tvs_email_users(id) ON DELETE CASCADE,
            PRIMARY KEY (member_id,meeting_id))');
        $this->query('INSERT INTO tvs_board_hidden(meeting_id,member_id) VALUES(?,?) ON CONFLICT DO NOTHING',
            $meeting,$viewer);
    }

    private function restoreHidden(array $a,string $viewer):array {
        $this->fields($a,['op','profileId','id']);
        if (($a['profileId']??null)!==$viewer) throw new ApiError(409,'account');
        $args=[$viewer];
        $where='member_id=?';
        if (array_key_exists('id',$a)) {
            if (!is_string($a['id'])||!preg_match('/^[a-f0-9]{32}$/D',$a['id'])) throw new ApiError(400,'fields');
            $where.=' AND meeting_id=?';
            $args[]=$a['id'];
        }
        if (!$this->hasTable('tvs_board_hidden')) return ['restored'=>0];
        return ['restored'=>$this->query("DELETE FROM tvs_board_hidden WHERE $where",...$args)->rowCount()];
    }

    private function fileReport(string $meeting,string $viewer,string $reason):array {
        $this->reviewSchema();
        $prior=$this->query('SELECT r.id,d.verdict FROM tvs_board_reports r
            LEFT JOIN tvs_board_decisions d ON d.report_id=r.id WHERE meeting_id=? AND member_id=?',
            $meeting,$viewer)->fetch(PDO::FETCH_ASSOC);
        if ($prior) return ['id'=>(int)$prior['id'],'duplicate'=>true,'verdict'=>$prior['verdict']];
        if ((int)$this->query('SELECT COUNT(*) FROM tvs_board_reports WHERE member_id=? AND created>?',
            $viewer,time()-3600)->fetchColumn()>=20) throw new ApiError(429,'reportLimit');
        // SQLite может выдать прежний номер после удаления последней жалобы вместе с профилем.
        $this->db->exec('INSERT INTO tvs_report_counter VALUES(1,(SELECT COALESCE(MAX(id),0)+1 FROM tvs_board_reports))
            ON CONFLICT(singleton) DO UPDATE SET last_id=MAX(last_id+1,excluded.last_id)');
        $this->query('INSERT INTO tvs_board_reports(id,meeting_id,member_id,reason,created)
            SELECT last_id,?,?,?,? FROM tvs_report_counter WHERE singleton=1',$meeting,$viewer,$reason,time());
        return ['id'=>(int)$this->db->lastInsertId(),'duplicate'=>false];
    }

    private function reports(array $a):array {
        $this->fields($a,['op','profileId','cursor','history']);
        $cursor=$a['cursor']??0;
        $history=$a['history']??false;
        if (!is_int($cursor)||$cursor<0||!is_bool($history)) throw new ApiError(400,'fields');
        $ascending=!$history;
        $where=$history?'d.report_id IS NOT NULL':'d.report_id IS NULL';
        $args=[];
        if ($cursor) {
            $where.=$ascending?' AND r.id>?':' AND r.id<?';
            $args[]=$cursor;
        }
        $order=$ascending?'ASC':'DESC';
        $rows=$this->query("SELECT r.id,r.reason,r.created,r.meeting_id,m.starts,m.title,m.place,
            m.cover IS NOT NULL AS photo,u.name,u.emoji,d.verdict,d.decided,
            (SELECT basis FROM tvs_case_events WHERE report_id=r.id AND action IN ('keep','hide','closed','underage') ORDER BY seq LIMIT 1) AS basis
            FROM tvs_board_reports r JOIN tvs_board_meetings m ON m.id=r.meeting_id
            LEFT JOIN tvs_email_users u ON u.id=m.owner_id
            LEFT JOIN tvs_board_decisions d ON d.report_id=r.id
            WHERE $where ORDER BY r.id $order LIMIT 21",...$args)->fetchAll(PDO::FETCH_ASSOC);
        $paused=$this->safetyPause();
        $items=[];
        foreach (array_slice($rows,0,20) as $r) {
            $active=$r['starts']>time()-1800 && $r['name']!==null;
            $row=['id'=>(int)$r['id'],'reason'=>$r['reason'],'created'=>(int)$r['created'],
                'verdict'=>$r['verdict'],'decided'=>$r['decided'],'active'=>$active];
            if (!$history) $row['due']=(int)$r['created']+self::REPORT_WINDOW;
            else $row['basis']=$r['basis'];
            // Не показываем снятые материалы даже в истории решений.
            if ($active) {
                $row['title']=$r['title'];
                if (!$history) $row+=['place'=>$r['place'],'starts'=>$r['starts'],'photo'=>!$paused&&(bool)$r['photo'],
                    'author'=>['name'=>$r['name'],'emoji'=>$r['emoji']]];
            }
            if (!$history) $row['meeting']=$r['meeting_id'];
            $items[]=$row;
        }
        $page=['items'=>$items,'next'=>count($rows)>20?(int)$rows[19]['id']:null];
        // Возможность пересмотра не зависит от удаления жалобы заявителем.
        if ($history&&!$cursor&&$this->hasTable('tvs_age_access')) {
            $limits=$this->query('SELECT report_id AS id,restricted_at AS created FROM tvs_age_access
                WHERE restricted_at IS NOT NULL ORDER BY restricted_at DESC')->fetchAll(PDO::FETCH_ASSOC);
            if ($limits) $page['restrictions']=$limits;
        }
        $page['now']=time();
        $page['late']=$this->caseTotals($page['now']);
        return $page;
    }

    private function decide(array $a,string $viewer):array {
        $this->fields($a,['op','profileId','reportId','meeting','decision','created','basis']);
        $id=$a['reportId']??null;
        $decision=$a['decision']??null;
        if (!is_int($id)||$id<1||!in_array($decision,['hide','keep','closed','underage','restoreAge'],true))
            throw new ApiError(400,'fields');
        if ($decision==='restoreAge') {
            if (!$this->hasTable('tvs_age_access')||!is_int($a['created']??null)) throw new ApiError(409,'stale');
            $owner=$this->query('SELECT user_id FROM tvs_age_access WHERE report_id=? AND restricted_at=?',
                $id,$a['created'])->fetchColumn();
            if (!$owner) throw new ApiError(409,'stale');
            $this->accounts->restrictAge($owner,$id,false);
            if ($this->query('SELECT 1 FROM tvs_board_decisions WHERE report_id=?',$id)->fetchColumn()) {
                $now=time();
                $this->recordCase($id,null,'restoreAge','verified',$now+self::REVIEW_INTERVAL,$viewer,$now);
            }
            return ['count'=>1,'restored'=>true];
        }
        $row=$this->query('SELECT r.meeting_id,r.created,r.reason,m.owner_id,m.starts,d.verdict FROM tvs_board_reports r
            JOIN tvs_board_meetings m ON m.id=r.meeting_id LEFT JOIN tvs_board_decisions d ON d.report_id=r.id
            WHERE r.id=?',$id)->fetch(PDO::FETCH_ASSOC);
        if (!$row||$row['verdict']!==null||($a['meeting']??null)!==$row['meeting_id']||
            ($a['created']??null)!==(int)$row['created']) throw new ApiError(409,'stale');
        $meeting=$row['meeting_id'];
        $now=time();
        $basis=$this->basis($decision,$a['basis']??match($decision) {
            'closed'=>'ended','underage'=>'minor',default=>null
        });
        if ($decision==='underage') {
            $owner=$row['owner_id'];
            if ($row['reason']!==self::AGE_REASON||$row['starts']<=$now-1800||!$owner||$owner===$viewer||
                !$this->query('SELECT 1 FROM tvs_email_users WHERE id=?',$owner)->fetchColumn()||
                isset($this->accounts->ageRecord($owner)['restricted_at'])) throw new ApiError(409,'stale');
            $this->accounts->restrictAge($owner,$id,true);
            $this->stops();
            $this->stopShowing('owner_id=? AND starts>?',[$owner,$now-1800]);
            $this->query('DELETE FROM tvs_board_reactions WHERE member_id=?
                AND meeting_id IN (SELECT id FROM tvs_board_meetings WHERE starts>?)',$owner,$now-1800);
            $this->query("INSERT INTO tvs_board_decisions(report_id,verdict,decided,reviewer) VALUES(?,'hide',?,?)",
                $id,$now,$viewer);
            $this->recordCase($id,null,$decision,$basis,$now+self::REVIEW_INTERVAL,$viewer,$now);
            return ['count'=>1,'hidden'=>true,'restricted'=>true];
        }
        if (($row['starts']>$now-1800)===($decision==='closed')) throw new ApiError(409,'stale');
        if ($decision==='hide') {
            $this->stops();
            if ($this->stopShowing('id=? AND starts>?',[$meeting,$now-1800])['stopped']!==1)
                throw new ApiError(409,'stale');
        }
        // Снятие и закрытие недоступной карточки покрывают все открытые обращения по ней.
        // Отклонение одной жалобы не отклоняет остальные.
        $filter=$decision==='keep'?'r.id=?':'r.meeting_id=?';
        $ids=$this->query("SELECT r.id FROM tvs_board_reports r LEFT JOIN tvs_board_decisions d ON d.report_id=r.id
            WHERE d.report_id IS NULL AND $filter",$decision==='keep'?$id:$meeting)->fetchAll(PDO::FETCH_COLUMN);
        $count=$this->query("INSERT INTO tvs_board_decisions(report_id,verdict,decided,reviewer)
            SELECT r.id,?,?,? FROM tvs_board_reports r LEFT JOIN tvs_board_decisions d ON d.report_id=r.id
            WHERE d.report_id IS NULL AND $filter",$decision,$now,$viewer,$decision==='keep'?$id:$meeting)->rowCount();
        if (!$count||$count!==count($ids)) throw new ApiError(409,'stale');
        foreach ($ids as $report) $this->recordCase((int)$report,null,$decision,$basis,$now+self::REVIEW_INTERVAL,$viewer,$now);
        return ['count'=>$count,'hidden'=>$decision==='hide'];
    }
}
