<?php
declare(strict_types=1);

// Письма и документы остаются в канале обращения. В реестре нет произвольных текстов.
trait Casework {
    private const REVIEW_INTERVAL=30*86400;
    private const REPORT_WINDOW=86400;
    private const REQUEST_TYPES=['access','correct','erase','restrict','withdraw','stop','publication','copyright','other'];
    private const GROUNDS=[
        'keep'=>['valid','insufficient'],
        'hide'=>['rules','privacy','rights','safety'],
        'closed'=>['ended'],
        'underage'=>['minor'],
        'restoreAge'=>['verified'],
        'hold'=>['dispute','obligation','investigation'],
        'release'=>['finished'],
        'complete'=>['fulfilled','partial','refused','withdrawn'],
        'process'=>['checking'],
        'reschedule'=>['correction','extension'],
    ];

    private function caseSchema():void {
        $this->db->exec("CREATE TABLE IF NOT EXISTS tvs_rights_requests (
            id INTEGER PRIMARY KEY AUTOINCREMENT, nonce TEXT NOT NULL UNIQUE,
            kind TEXT NOT NULL, received INTEGER NOT NULL, deadline INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS tvs_case_events (
            seq INTEGER PRIMARY KEY AUTOINCREMENT,
            report_id INTEGER REFERENCES tvs_board_reports(id) ON DELETE CASCADE,
            request_id INTEGER REFERENCES tvs_rights_requests(id) ON DELETE CASCADE,
            action TEXT NOT NULL, basis TEXT NOT NULL, happened INTEGER NOT NULL, due INTEGER NOT NULL,
            reviewer TEXT REFERENCES tvs_email_users(id) ON DELETE SET NULL,
            CHECK ((report_id IS NULL) <> (request_id IS NULL))
        );
        CREATE INDEX IF NOT EXISTS report_steps ON tvs_case_events(report_id,seq);
        CREATE INDEX IF NOT EXISTS request_steps ON tvs_case_events(request_id,seq)");
    }

    private function basis(string $action,mixed $value):string {
        if (!isset(self::GROUNDS[$action])||!in_array($value,self::GROUNDS[$action],true)) throw new ApiError(400,'caseFields');
        return $value;
    }

    private function recordCase(?int $report,?int $request,string $action,string $basis,int $due,string $viewer,int $now):void {
        $this->query('INSERT INTO tvs_case_events(report_id,request_id,action,basis,happened,due,reviewer)
            VALUES(?,?,?,?,?,?,?)',$report,$request,$action,$basis,$now,$due,$viewer);
    }

    // Старые решения не получают вымышленных причин. Первый пересмотр через 30 дней от решения.
    private function caseRows():string {
        $interval=self::REVIEW_INTERVAL;
        return "SELECT 'report' AS source,r.id,r.reason AS kind,r.created AS received,d.verdict AS outcome,
            d.decided AS closed,COALESCE(e.seq,0) AS version,COALESCE(e.due,d.decided+$interval) AS due,
            COALESCE(e.action,d.verdict) AS state,e.basis FROM tvs_board_reports r
            JOIN tvs_board_decisions d ON d.report_id=r.id
            LEFT JOIN tvs_case_events e ON e.seq=(SELECT max(seq) FROM tvs_case_events WHERE report_id=r.id)
            UNION ALL SELECT 'request',q.id,q.kind,q.received,done.basis,done.happened,
            e.seq,e.due,e.action,e.basis FROM tvs_rights_requests q
            JOIN tvs_case_events e ON e.seq=(SELECT max(seq) FROM tvs_case_events WHERE request_id=q.id)
            LEFT JOIN tvs_case_events done ON done.seq=(SELECT max(seq) FROM tvs_case_events
              WHERE request_id=q.id AND action='complete')";
    }

    private function caseTotals(int $now):array {
        $late=$now-self::REPORT_WINDOW;
        $pending=$this->query('SELECT count(*) FROM tvs_board_reports r LEFT JOIN tvs_board_decisions d ON r.id=d.report_id
            WHERE d.report_id IS NULL AND r.created<=?',$late)->fetchColumn();
        $totals=$this->query("SELECT count(CASE WHEN closed IS NULL THEN 1 END) AS requests,
            count(CASE WHEN closed IS NOT NULL THEN 1 END) AS reviews FROM (".$this->caseRows().")
            WHERE state<>'release' AND due<=$now")->fetch(PDO::FETCH_ASSOC);
        return ['reports'=>(int)$pending,'requests'=>(int)$totals['requests'],'reviews'=>(int)$totals['reviews']];
    }

    private function caseList(array $a):array {
        $this->fields($a,['op','profileId','view','offset']);
        $offset=$a['offset']??0;
        if (!is_int($offset)||$offset<0||$offset>10000000) throw new ApiError(400,'caseFields');
        $where=match($a['view']??null) {
            'requests'=>'closed IS NULL',
            'reviews'=>'closed IS NOT NULL',
            default=>throw new ApiError(400,'caseFields')
        };
        $rows=$this->query("SELECT * FROM (".$this->caseRows().") WHERE $where
            ORDER BY state='release',due,source,id LIMIT 21 OFFSET $offset")->fetchAll(PDO::FETCH_ASSOC);
        $now=time();
        return ['items'=>array_slice($rows,0,20),'next'=>count($rows)>20?$offset+20:null,
            'late'=>$this->caseTotals($now),'now'=>$now];
    }

    private function findCase(array $a):array {
        $source=$a['source']??null;
        $id=$a['id']??null;
        if (!in_array($source,['report','request'],true)||!is_int($id)||$id<1) throw new ApiError(400,'caseFields');
        $row=$this->query('SELECT * FROM ('.$this->caseRows().') WHERE source=? AND id=CAST(? AS INTEGER)',$source,$id)->fetch(PDO::FETCH_ASSOC);
        if (!$row||($a['version']??null)!==(int)$row['version']) throw new ApiError(409,'caseChanged');
        return $row;
    }

    private function caseHistory(array $a):array {
        $this->fields($a,['op','profileId','source','id','version','before']);
        $row=$this->findCase($a);
        $field=$row['source']==='report'?'report_id':'request_id';
        $before=$a['before']??PHP_INT_MAX;
        if (!is_int($before)||$before<1) throw new ApiError(400,'caseFields');
        $steps=$this->query("SELECT seq,action,basis,happened,due FROM tvs_case_events
            WHERE $field=? AND seq<? ORDER BY seq DESC LIMIT 21",$row['id'],$before)->fetchAll(PDO::FETCH_ASSOC);
        return ['items'=>array_slice($steps,0,20),'next'=>count($steps)>20?$steps[19]['seq']:null];
    }

    private function caseAction(array $a,string $viewer):array {
        $now=time();
        $action=$a['action']??null;
        if ($action==='register') {
            $this->fields($a,['op','profileId','action','kind','received','due','nonce']);
            $kind=$a['kind']??null;
            $received=$a['received']??null;
            $deadline=$a['due']??null;
            $nonce=$a['nonce']??null;
            if (!in_array($kind,self::REQUEST_TYPES,true)||!is_string($nonce)||!preg_match('/^[0-9a-f]{32}$/D',$nonce)
                ||!is_int($received)||$received<1||$received>$now||!is_int($deadline)||$deadline<$received||
                $deadline>$received+366*86400) throw new ApiError(400,'caseFields');
            $prior=$this->query('SELECT * FROM tvs_rights_requests WHERE nonce=?',$nonce)->fetch(PDO::FETCH_ASSOC);
            if ($prior) {
                if ($prior['kind']!==$kind||$prior['received']!=$received||$prior['deadline']!=$deadline)
                    throw new ApiError(409,'caseChanged');
                return ['id'=>(int)$prior['id']];
            }
            $this->query('INSERT INTO tvs_rights_requests(nonce,kind,received,deadline) VALUES(?,?,?,?)',$nonce,$kind,$received,$deadline);
            $id=(int)$this->db->lastInsertId();
            $this->recordCase(null,$id,'register','received',$deadline,$viewer,$now);
            return ['id'=>$id];
        }
        $this->fields($a,['op','profileId','action','source','id','version','basis','due']);
        $row=$this->findCase($a);
        $open=$row['closed']===null;
        if (!in_array($action,$open?['process','reschedule','complete']:['hold','release'],true))
            throw new ApiError(400,'caseFields');
        if ($action==='process'&&$row['state']!=='register') throw new ApiError(409,'caseChanged');
        $basis=$this->basis($action,$a['basis']??null);
        $due=$a['due']??null;
        if (in_array($action,['hold','reschedule'],true)) {
            if (!is_int($due)||$due<=($action==='hold'?$now:$row['received'])||
                $due>$now+($action==='hold'?self::REVIEW_INTERVAL:366*86400)) throw new ApiError(400,'caseFields');
        } else {
            if (array_key_exists('due',$a)) throw new ApiError(400,'caseFields');
            if ($row['state']===$action) throw new ApiError(409,'caseChanged');
            $due=match($action) {
                'release'=>$now+86400,'complete'=>$now+self::REVIEW_INTERVAL,default=>(int)$row['due']
            };
        }
        $report=$row['source']==='report';
        $this->recordCase($report?$row['id']:null,$report?null:$row['id'],$action,$basis,$due,$viewer,$now);
        return ['id'=>(int)$row['id']];
    }
}
