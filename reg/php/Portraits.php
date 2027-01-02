<?php
declare(strict_types=1);

// Отдельно от прежних публичных аватаров. Старые файлы не возвращаем.
trait Portraits {
    private function portraitsExist():bool {
        return (bool)$this->query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='tvs_portraits'")->fetchColumn();
    }

    public function portrait(string $id,bool $owner=false):array {
        if (!$this->portraitsExist()) return [];
        $row=$this->query('SELECT stamp,jpeg,policy FROM tvs_portraits WHERE user_id=?',$id)->fetch(PDO::FETCH_ASSOC);
        if (!$row||(!$owner&&(!in_array($row['policy'],[$this->privacyVersion(),'__V35_PRIVACY__','__V34_PRIVACY__','__V33_PRIVACY__','__V32_PRIVACY__','__V31_PRIVACY__','__V30_PRIVACY__','__V29_PRIVACY__'],true)||$this->ageState($id)!=='confirmed'))) return [];
        return ['portrait'=>'data:image/jpeg;base64,'.base64_encode($row['jpeg'])]+($owner?['portraitStamp'=>$row['stamp']]:[]);
    }

    private function savePortrait(string $id,array $data):void {
        if (!array_intersect(['portrait','portraitStamp','portraitPolicy'],array_keys($data))) return;
        $stamp=$data['portraitStamp']??null;
        $value=$data['portrait']??null;
        if (!is_string($stamp)||!is_string($value)) throw new ApiError(400,'image');
        if (!$this->contactsEnabled||($data['portraitPolicy']??null)!==$this->privacyVersion()) throw new ApiError(422,'consent');
        if ($value!=='') $this->requireAdult($id);
        $this->db->exec('CREATE TABLE IF NOT EXISTS tvs_portraits (
            seq INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT UNIQUE NOT NULL REFERENCES tvs_email_users(id) ON DELETE CASCADE,
            stamp TEXT UNIQUE NOT NULL, jpeg BLOB NOT NULL, policy TEXT NOT NULL, saved INTEGER NOT NULL)');
        $old=$this->query('SELECT stamp FROM tvs_portraits WHERE user_id=?',$id)->fetchColumn();
        if (($old?:'')!==$stamp) throw new ApiError(409,'changed');
        if ($old) $this->query('DELETE FROM tvs_portraits WHERE user_id=?',$id);
        if ($value==='') return;
        $prefix='data:image/jpeg;base64,';
        if (strlen($value)>160000||!str_starts_with($value,$prefix)) throw new ApiError(400,'image');
        $jpeg=base64_decode(substr($value,strlen($prefix)),true);
        $info=$jpeg?@getimagesizefromstring($jpeg):false;
        if (!$info||$info[0]!==256||$info[1]!==256||$info[2]!==IMAGETYPE_JPEG||!str_ends_with($jpeg,"\xff\xd9"))
            throw new ApiError(400,'image');
        if (function_exists('imagecreatefromstring')&&function_exists('imagejpeg')) {
            $image=@imagecreatefromstring($jpeg);
            if (!$image) throw new ApiError(400,'image');
            ob_start();
            try { imagejpeg($image,null,88); $jpeg=ob_get_contents(); } finally { ob_end_clean(); }
            if (!$jpeg) throw new ApiError(400,'image');
        } elseif (str_contains($jpeg,"\xff\xe1")) throw new ApiError(400,'image');
        $this->query('INSERT INTO tvs_portraits(user_id,stamp,jpeg,policy,saved) VALUES(?,?,CAST(? AS BLOB),?,?)',
            $id,bin2hex(random_bytes(16)),$jpeg,$data['portraitPolicy'],time());
    }

    // Board до вызова проверяет роль, возраст, сеанс и идентификатор модератора.
    public function reviewPortraits(array $a):array {
        if ($a['op']==='removePortrait') {
            if (array_diff(array_keys($a),['op','profileId','stamp'])||!is_string($a['stamp']??null)) throw new ApiError(400,'fields');
            if (!$this->portraitsExist()||!$this->query('DELETE FROM tvs_portraits WHERE stamp=?',$a['stamp'])->rowCount())
                throw new ApiError(409,'caseChanged');
            return ['removed'=>true];
        }
        $cursor=$a['cursor']??0;
        if (array_diff(array_keys($a),['op','profileId','cursor'])||!is_int($cursor)||$cursor<0) throw new ApiError(400,'fields');
        $out=['items'=>[],'next'=>null];
        if (!$this->portraitsExist()) return $out;
        $rows=$this->query('SELECT p.seq,p.jpeg,p.stamp,u.name FROM tvs_portraits p JOIN tvs_email_users u ON u.id=p.user_id
            WHERE p.seq>CAST(? AS INTEGER) ORDER BY p.seq LIMIT 21',$cursor);
        foreach ($rows as $r) {
            if (count($out['items'])===20) { $out['next']=$cursor; break; }
            $cursor=(int)$r['seq'];
            $out['items'][]=['stamp'=>$r['stamp'],'name'=>$r['name'],'portrait'=>'data:image/jpeg;base64,'.base64_encode($r['jpeg'])];
        }
        return $out;
    }
}
