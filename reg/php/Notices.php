<?php
declare(strict_types=1);

// Состояние вычисляется заново из действующих прав. Отдельных копий имён и адресов нет.
trait Notices {
    private function notices(array $a,string $viewer,string $token):array {
        $op=$a['op'];
        if ($op==='subscribe'||$op==='unsubscribe') {
            $this->fields($a,['op','profileId','endpoint',...($op==='subscribe'?['consent']:[])]);
            if (!$this->push) throw new ApiError(503,'pushPaused');
            return $this->push->change($this->db,$viewer,$token,$a);
        }
        if ($op==='readNotices') {
            $this->fields($a,['op','profileId','through']);
            $at=$a['through']??null;
            if (!is_int($at)||$at<0||$at>time()) throw new ApiError(400,'fields');
            $this->db->exec('CREATE TABLE IF NOT EXISTS tvs_notice_views (
                member_id TEXT PRIMARY KEY REFERENCES tvs_email_users(id) ON DELETE CASCADE, seen INTEGER NOT NULL)');
            $this->query('INSERT INTO tvs_notice_views VALUES(?,?) ON CONFLICT(member_id)
                DO UPDATE SET seen=max(seen,excluded.seen)',$viewer,$at);
            return ['read'=>true];
        }
        $this->fields($a,['op','profileId']);
        $now=time();
        $seen=$this->hasTable('tvs_notice_views')?(int)$this->query(
            'SELECT seen FROM tvs_notice_views WHERE member_id=?',$viewer)->fetchColumn():0;
        return ['items'=>$this->noticeList($viewer,$now),'through'=>$now,'seen'=>$seen,
            'push'=>$this->push?->state($this->db,$viewer,$token)??null];
    }

    public function noticeList(string $viewer,int $now):array {
        if (!$viewer||!$this->accounts->contactsEnabled) return [];
        $hasMembers=$this->hasTable('tvs_board_participants');
        $member=$hasMembers?'(SELECT confirmed_at FROM tvs_board_participants p WHERE p.meeting_id=m.id AND p.member_id=:me)':'NULL';
        $latest=$hasMembers?'(SELECT max(confirmed_at) FROM tvs_board_participants p WHERE p.meeting_id=m.id AND p.member_id<>m.owner_id)':'NULL';
        $here=$this->hasTable('tvs_board_arrivals')?'(SELECT arrived FROM tvs_board_arrivals a WHERE a.meeting_id=m.id AND a.member_id=m.owner_id)':'NULL';
        $stop=$this->hasTable('tvs_board_stops')?'(SELECT stopped FROM tvs_board_stops s WHERE s.meeting_id=m.id)':'NULL';
        $answered=$this->hasTable('tvs_board_feedback')?'EXISTS(SELECT 1 FROM tvs_board_feedback f WHERE f.meeting_id=m.id AND f.member_id=:me)':'0';
        $exclude=' AND NOT EXISTS(SELECT 1 FROM tvs_board_reports r WHERE r.meeting_id=m.id AND r.member_id=:me)';
        if ($this->hasTable('tvs_board_hidden')) $exclude.=' AND NOT EXISTS(SELECT 1 FROM tvs_board_hidden h WHERE h.meeting_id=m.id AND h.member_id=:me)';
        if ($this->hasTable('tvs_contact_blocks')) $exclude.=' AND NOT EXISTS(SELECT 1 FROM tvs_contact_blocks b WHERE b.owner_id=m.owner_id AND b.member_id=:me)';
        $q=$this->db->prepare("SELECT m.id,m.title,m.starts,m.owner_id=:me AS mine,$member AS joined,
            $latest AS latest,$here AS arrived,$stop AS stopped,$answered AS answered FROM tvs_board_meetings m
            WHERE (m.starts>:since OR (m.starts=0 AND $stop>:yesterday))
            AND (m.owner_id=:me OR $member IS NOT NULL) $exclude ORDER BY m.starts DESC");
        $q->execute(['me'=>$viewer,'since'=>$now-88200,'yesterday'=>$now-86400]);
        $out=[];
        foreach ($q as $r) {
            $start=(int)$r['starts'];$mine=(bool)$r['mine'];
            $add=static function(string $kind,int $at)use(&$out,$r,$mine){
                $out[]=['id'=>$r['id'],'title'=>$kind==='cancelled'?'':$r['title'],'mine'=>$mine,'kind'=>$kind,'at'=>$at];
            };
            if (!$start) {
                if (!$mine&&$r['stopped']) $add('cancelled',(int)$r['stopped']);
            } elseif ($now>=$start+1800) {
                if (!$r['answered']) $add('feedback',$start+1800);
            } else {
                if ($mine&&$r['latest']&&$r['latest']>$now-86400) $add('joined',(int)$r['latest']);
                if ($now>=$start-900&&$now<$start) $add('soon',$start-900);
                if (!$mine&&$r['arrived']&&$now>=$start-900) $add('here',(int)$r['arrived']);
            }
        }
        usort($out,static fn($a,$b)=>$b['at']<=>$a['at']?:strcmp($a['id'],$b['id']));
        return array_slice($out,0,50);
    }
}
