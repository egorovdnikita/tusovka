<?php
declare(strict_types=1);
// Только для изолированных тестов с подставной доставкой.
function mailbox(string $label,string $domain='mail.ru'):string {
    if (PHP_SAPI!=='cli'||function_exists('mail')||function_exists('proc_open')) throw new RuntimeException();
    return 'test-'.substr(hash('sha256',$label),0,20).'@'.$domain;
}

// В этих тестах каждое изменение профиля получает отдельный код подставной доставки.
function confirmedEdit(Accounts $accounts,PDO $db,array $session,string $email,array $fields,string &$code):array {
    if (PHP_SAPI!=='cli'||function_exists('mail')||function_exists('proc_open')) throw new RuntimeException();
    $db->exec('UPDATE tvs_email_sends SET sent=sent-86401');
    $edit=['editProfileId'=>$session['user']['id']];
    $challenge=$accounts->start(['email'=>$email]+$edit,'192.0.2.6',$session['token']);
    return $accounts->verify(['id'=>$challenge['id'],'code'=>$code]+$edit+$fields,$session['token']);
}
