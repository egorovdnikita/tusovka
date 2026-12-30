import {readFileSync} from 'node:fs';

// Почтовые клиенты могут удалить CSS-переменные. Раскрываем ссылки Box UI при сборке.
export function buildCodeMail(php,primitives,theme,appIcon){
  const colors=new Map([...primitives.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([,key,value])=>[key,value]));
  const html=readFileSync('reg/mail/code.html','utf8')
    .replaceAll('{{font}}',"ui-rounded, 'SF Pro Rounded', -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif")
    .replace(/\{\{(light|dark)\.([\w-]+)\}\}/g,(_,mode,key)=>{
      const block=theme.split('[data-theme="'+mode+'"] {')[1]?.split('}')[0];
      const name=block?.match(new RegExp('--surface-base-'+key+': var\\(--([\\w-]+)\\)'))?.[1];
      let color=colors.get(name);
      for(let depth=0;depth<6&&color?.startsWith('var(');depth++)color=colors.get(color.slice(6,-1));
      if(!/^#[0-9a-f]{6}$/i.test(color))throw Error('Не найден цвет письма '+mode+' '+key);
      return color;
    });
  const image=name=>readFileSync('reg/mail/'+name+'.png').toString('base64');
  return php.replace('__MAIL_HTML__',html)
    .replace('__MAIL_APP_ICON__',appIcon)
    .replace('__MAIL_LOGIN__',image('open-mailbox-with-raised-flag'))
    .replace('__MAIL_EDIT__',image('pencil'))
    .replace('__MAIL_DELETE__',image('warning'));
}
