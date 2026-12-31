<?php
declare(strict_types=1);

trait ProfileAppearance {
    private function saveAppearance(string $id,array $data):void {
        if (!array_key_exists('avatarColor',$data)&&!array_key_exists('statusEmoji',$data)) return;
        $color=$data['avatarColor']??null;
        $status=$data['statusEmoji']??null;
        // Старый клиент мог отправить пустой статус при смене цвета.
        if ($status==='') $status='⚡';
        if (!in_array($color,['','berry','honey','mint','sky','iris','rose','slate'],true)||
            !self::singleEmoji($status)) throw new ApiError(400,'emoji');
        $this->db->exec('CREATE TABLE IF NOT EXISTS tvs_profile_appearance (
            user_id TEXT PRIMARY KEY NOT NULL REFERENCES tvs_email_users(id) ON DELETE CASCADE,
            color TEXT NOT NULL,status TEXT NOT NULL)');
        $this->query('INSERT INTO tvs_profile_appearance VALUES(?,?,?)
            ON CONFLICT(user_id) DO UPDATE SET color=excluded.color,status=excluded.status',$id,$color,$status);
    }

    public function appearance(string $id):array {
        if (!$this->query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='tvs_profile_appearance'")->fetchColumn()) return [];
        return $this->query('SELECT color AS avatarColor,status AS statusEmoji FROM tvs_profile_appearance WHERE user_id=?',$id)
            ->fetch(PDO::FETCH_ASSOC)?:[];
    }
}
