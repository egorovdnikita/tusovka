<?php
declare(strict_types=1);

// Сводка по всему сайту. Ни идентификаторов людей, ни параметров запросов.
final class SafetySignals {
    private const LIMITS=['denied'=>5,'moderation'=>3,'throttle'=>3,'images'=>120,'lists'=>60,'contacts'=>20];
    public static function record(PDO $db,string $op,int $status,int $now):void {
        $private=in_array($op,['participantAvatar','contacts','directions','publicProfile'],true);
        $admin=in_array($op,Board::REVIEW_OPS,true);
        $kind=match(true) {
            $status===429&&($private||$admin||in_array($op,['/auth-api/start','/auth-api/verify','telegramCheck'],true))=>'throttle',
            $admin&&in_array($status,[401,403],true)=>'moderation',
            $private&&in_array($status,[401,403,404],true)=>'denied',
            $status!==200=>null,
            $op==='participantAvatar'||$op==='cover'=>'images',
            $op==='participants'=>'lists',
            $op==='contacts'=>'contacts',
            default=>null
        };
        if ($kind===null) return;
        $slot=intdiv($now,300)*300;
        $db->exec('CREATE TABLE IF NOT EXISTS tvs_safety_signals (
            slot INTEGER NOT NULL, kind TEXT NOT NULL, hits INTEGER NOT NULL, threshold INTEGER NOT NULL,
            reviewed INTEGER, PRIMARY KEY(slot,kind))');
        $db->prepare('INSERT INTO tvs_safety_signals(slot,kind,hits,threshold) VALUES(?,?,1,?)
            ON CONFLICT(slot,kind) DO UPDATE SET hits=hits+1')->execute([$slot,$kind,self::LIMITS[$kind]]);
    }
}

trait Incidents {
    public const REVIEW_OPS=['portraits','removePortrait','queue','decide','caseList','caseHistory','caseAction','incidents','incidentAction'];
    private const INCIDENT_KINDS=['photos','contacts','account','exposure','other'];
    private const INCIDENT_CAUSES=['access','config','account','external','mistake','unknown'];
    private const INCIDENT_MEASURES=['blocked','fixed','sessions','removed','contained','notNeeded'];

    private function incidentSchema():void {
        $this->db->exec("CREATE TABLE IF NOT EXISTS tvs_incidents (
            id INTEGER PRIMARY KEY AUTOINCREMENT, nonce TEXT UNIQUE NOT NULL, kind TEXT NOT NULL,
            detected INTEGER NOT NULL, created INTEGER NOT NULL, stage TEXT NOT NULL DEFAULT 'check',
            frozen INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 1,
            first_sent INTEGER, final_sent INTEGER, closed INTEGER);
            CREATE INDEX IF NOT EXISTS incident_state ON tvs_incidents(closed,frozen);
            CREATE TABLE IF NOT EXISTS tvs_incident_steps (
                incident INTEGER NOT NULL REFERENCES tvs_incidents(id) ON DELETE CASCADE,
                version INTEGER NOT NULL, action TEXT NOT NULL, happened INTEGER NOT NULL,
                cause TEXT, measure TEXT, PRIMARY KEY(incident,version))");
    }

    private function safetyPause():bool {
        return $this->hasTable('tvs_incidents')&&(bool)$this->query(
            'SELECT 1 FROM tvs_incidents WHERE closed IS NULL AND frozen=1 LIMIT 1')->fetchColumn();
    }

    private function securitySummary():array {
        $signals=$this->hasTable('tvs_safety_signals')?(int)$this->query(
            'SELECT count(*) FROM tvs_safety_signals WHERE hits>=threshold AND reviewed IS NULL')->fetchColumn():0;
        $open=$this->hasTable('tvs_incidents')?(int)$this->query(
            'SELECT count(*) FROM tvs_incidents WHERE closed IS NULL')->fetchColumn():0;
        return ['open'=>$open,'signals'=>$signals,'paused'=>$this->safetyPause()];
    }

    private function incidents(array $a):array {
        $this->fields($a,['op','profileId','offset','archive','signalOffset']);
        $offset=$a['offset']??0;
        $start=$a['signalOffset']??0;
        $archive=$a['archive']??false;
        if (!is_bool($archive)||!is_int($offset)||!is_int($start)||min($offset,$start)<0||max($offset,$start)>10000000)
            throw new ApiError(400,'caseFields');
        $where=$archive?'closed IS NOT NULL':'closed IS NULL';
        $order=$archive?'closed DESC,id DESC':"frozen DESC,CASE stage WHEN 'check' THEN detected WHEN 'notify' THEN detected+86400
            WHEN 'initial' THEN detected+259200 ELSE 9223372036854775807 END,id";
        $rows=$this->query("SELECT id,kind,detected,created,stage,frozen,version,first_sent,final_sent,closed
            FROM tvs_incidents WHERE $where ORDER BY $order LIMIT 11 OFFSET $offset")->fetchAll(PDO::FETCH_ASSOC);
        $items=array_slice($rows,0,10);
        foreach ($items as &$row) {
            $row['steps']=$this->query('SELECT action,happened,cause,measure FROM tvs_incident_steps
                WHERE incident=? ORDER BY version',$row['id'])->fetchAll(PDO::FETCH_ASSOC);
        }
        $signals=$this->hasTable('tvs_safety_signals')?$this->query("SELECT slot,kind,hits,threshold,reviewed
            FROM tvs_safety_signals WHERE hits>=threshold AND reviewed IS ".($archive?'NOT ':'')."NULL
            ORDER BY slot DESC,kind LIMIT 11 OFFSET $start")->fetchAll(PDO::FETCH_ASSOC):[];
        return ['items'=>$items,'next'=>count($rows)>10?$offset+10:null,'now'=>time(),
            'signals'=>array_slice($signals,0,10),'moreSignals'=>count($signals)>10?$start+10:null,
            'security'=>$this->securitySummary()];
    }

    private function incidentAction(array $a):array {
        $now=time();
        $action=$a['action']??null;
        $base=['op','profileId','action'];
        if ($action==='review') {
            $this->fields($a,[...$base,'slot','kind','hits']);
            if (!is_int($a['slot']??null)||!is_string($a['kind']??null)||!is_int($a['hits']??null)||
                !$this->hasTable('tvs_safety_signals')||$a['slot']+300>$now||
                !$this->query('UPDATE tvs_safety_signals SET reviewed=? WHERE slot=? AND kind=? AND hits=?
                    AND hits>=threshold AND reviewed IS NULL',$now,$a['slot'],$a['kind'],$a['hits'])->rowCount())
                throw new ApiError(409,'caseChanged');
            return ['reviewed'=>true];
        }
        if ($action==='register') {
            $this->fields($a,[...$base,'nonce','detected','kind','freeze']);
            $nonce=$a['nonce']??null;
            $kind=$a['kind']??null;
            $detected=$a['detected']??null;
            $freeze=$a['freeze']??null;
            if (!is_string($nonce)||!preg_match('/^[a-f0-9]{32}$/D',$nonce)||!is_bool($freeze)||
                !in_array($kind,self::INCIDENT_KINDS,true)||!is_int($detected)||$detected<1||$detected>$now)
                throw new ApiError(400,'caseFields');
            $prior=$this->query('SELECT id,kind,detected FROM tvs_incidents WHERE nonce=?',$nonce)->fetch(PDO::FETCH_ASSOC);
            if ($prior) {
                $initial=$this->query('SELECT action FROM tvs_incident_steps WHERE incident=? AND version=1',$prior['id'])->fetchColumn();
                if ($prior['kind']!==$kind||$prior['detected']!==$detected||($initial==='registerFrozen')!==$freeze)
                    throw new ApiError(409,'caseChanged');
                return ['id'=>$prior['id']];
            }
            $this->query('INSERT INTO tvs_incidents(nonce,kind,detected,created,frozen) VALUES(?,?,?,?,?)',
                $nonce,$kind,$detected,$now,(int)$freeze);
            $id=(int)$this->db->lastInsertId();
            $this->query('INSERT INTO tvs_incident_steps(incident,version,action,happened) VALUES(?,1,?,?)',
                $id,$freeze?'registerFrozen':'register',$now);
            return ['id'=>$id];
        }
        $finish=in_array($action,['dismiss','close','exempt'],true);
        $sent=in_array($action,['initial','final'],true);
        $this->fields($a,[...$base,'id','version',...($finish?['cause','measure']:[]),...($sent?['sent']:[])]);
        $id=$a['id']??null;
        if (!is_int($id)||!is_int($a['version']??null)) throw new ApiError(400,'caseFields');
        $row=$this->query('SELECT * FROM tvs_incidents WHERE id=? AND closed IS NULL',$id)->fetch(PDO::FETCH_ASSOC);
        if (!$row||$row['version']!==$a['version']) throw new ApiError(409,'caseChanged');
        $stage=$row['stage'];
        $frozen=(int)$row['frozen'];
        $allowed=match($stage) {
            'check'=>['confirm','dismiss','exempt'],
            'notify'=>['initial'],'initial'=>['final'],'final'=>['close'],default=>[]
        };
        $allowed[]=$frozen?'resume':'freeze';
        if (!in_array($action,$allowed,true)||($finish&&$frozen)) throw new ApiError(409,'caseChanged');
        if ($finish&&(!in_array($a['cause']??null,self::INCIDENT_CAUSES,true)||
            !in_array($a['measure']??null,self::INCIDENT_MEASURES,true))) throw new ApiError(400,'caseFields');
        if ($sent&&(!is_int($a['sent']??null)||$a['sent']>$now||
            $a['sent']<($row['first_sent']??$row['detected']))) throw new ApiError(400,'caseFields');
        if ($action==='freeze'||$action==='resume') $frozen=(int)($action==='freeze');
        else $stage=$action==='confirm'?'notify':$action;
        $this->query('UPDATE tvs_incidents SET stage=?, frozen=?, first_sent=?, final_sent=?, closed=?, version=version+1 WHERE id=?',
            $stage,$frozen,$action==='initial'?$a['sent']:$row['first_sent'],$action==='final'?$a['sent']:$row['final_sent'],
            $finish?$now:null,$id);
        $this->query('INSERT INTO tvs_incident_steps VALUES(?,?,?,?,?,?)',$id,$row['version']+1,$action,$now,
            $a['cause']??null,$a['measure']??null);
        return ['id'=>$id];
    }
}
