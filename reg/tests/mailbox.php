<?php
declare(strict_types=1);
// Только для изолированных тестов с подставной доставкой.
function mailbox(string $label,string $domain='mail.ru'):string {
    if (PHP_SAPI!=='cli'||function_exists('mail')||function_exists('proc_open')) throw new RuntimeException();
    return 'test-'.substr(hash('sha256',$label),0,20).'@'.$domain;
}
