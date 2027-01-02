<?php
declare(strict_types=1);

// Заявление владельца профиля, не проверка паспорта. Не переносим отметки из старых согласий.
trait AdultAccess {
    private function ageSchema():void {
        $this->db->exec('CREATE TABLE IF NOT EXISTS tvs_age_access (
            user_id TEXT PRIMARY KEY REFERENCES tvs_email_users(id) ON DELETE CASCADE,
            confirmed_at INTEGER, agreement_version TEXT, privacy_version TEXT,
            restricted_at INTEGER, report_id INTEGER
        )');
    }

    public function ageRecord(string $id):?array {
        if (!$this->query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='tvs_age_access'")->fetchColumn()) return null;
        return $this->query('SELECT confirmed_at,agreement_version,privacy_version,restricted_at,report_id
            FROM tvs_age_access WHERE user_id=?',$id)->fetch(PDO::FETCH_ASSOC)?:null;
    }

    public function ageState(string $id):string {
        $record=$this->ageRecord($id);
        if (isset($record['restricted_at'])) return 'restricted';
        if (!isset($record['confirmed_at'])) return 'required';
        $privacy=$this->privacyVersion();
        // В № 33–35 было общее соглашение. Отметку возраста сохраняем только
        // для подлинной пары версий. Новое разрешение на картинку это не создаёт.
        if ($privacy==='__V36_PRIVACY__'&&$record['agreement_version']==='__V35_AGREEMENT__'&&
            in_array($record['privacy_version'],['__V33_PRIVACY__','__V34_PRIVACY__','__V35_PRIVACY__'],true))
            return 'confirmed';
        return $record['agreement_version']===$this->agreementVersion()&&$record['privacy_version']===$privacy?
            'confirmed':'required';
    }

    public function requireAdult(string $id):void {
        if ($this->ageState($id)!=='confirmed') throw new ApiError(403,'adultRequired');
    }

    private function recordAge(string $id,array $data):void {
        if (($data['adult']??null)!==true||($data['agreement']??null)!==$this->agreementVersion()||
            ($data['privacy']??null)!==$this->privacyVersion()) throw new ApiError(422,'consent');
        $this->ageSchema();
        if ($this->ageState($id)==='restricted') throw new ApiError(403,'adultRequired');
        $this->query('INSERT INTO tvs_age_access(user_id,confirmed_at,agreement_version,privacy_version)
            VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET confirmed_at=excluded.confirmed_at,
            agreement_version=excluded.agreement_version,privacy_version=excluded.privacy_version
            WHERE restricted_at IS NULL AND (confirmed_at IS NULL OR agreement_version IS NOT excluded.agreement_version
                OR privacy_version IS NOT excluded.privacy_version)',$id,time(),$data['agreement'],$data['privacy']);
    }

    public function confirmAge(string $token,array $data):array {
        if (array_diff(array_keys($data),['op','profileId','adult','agreement','privacy'])) throw new ApiError(400,'fields');
        return $this->atomic(function () use ($token,$data) {
            $id=$data['profileId']??null;
            $this->ownerHash($token,$id);
            $this->recordAge($id,$data);
            return ['confirmed'=>true];
        });
    }

    // Вызывается внутри решения модератора после проверки жалобы и владельца встречи.
    public function restrictAge(string $owner,int $report,bool $block):void {
        $this->ageSchema();
        if ($block) {
            $this->query('INSERT INTO tvs_age_access(user_id,restricted_at,report_id) VALUES(?,?,?)
                ON CONFLICT(user_id) DO UPDATE SET restricted_at=excluded.restricted_at,report_id=excluded.report_id,
                confirmed_at=NULL,agreement_version=NULL,privacy_version=NULL WHERE restricted_at IS NULL',
                $owner,time(),$report);
        } elseif (!$this->query('UPDATE tvs_age_access SET restricted_at=NULL,report_id=NULL
            WHERE user_id=? AND report_id=? AND restricted_at IS NOT NULL',$owner,$report)->rowCount()) {
            throw new ApiError(409,'stale');
        }
    }
}
