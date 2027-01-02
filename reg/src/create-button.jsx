import {createElement} from '../vendor/ui.js';
import {Button} from './product.jsx';
import {Glyph} from './person.jsx';

export function CreateButton({newDraft,resume,current=false,id='create',resumeLabel='Черновик',label='Создать'}){
  return <div className="create-morph">
    <Button type="button" id={id} aria-current={current?'page':undefined} family={current?'neutral':'static'} className="primary-pill" aria-label={resume?'Продолжить черновик':'Создать встречу'}
      startIcon={<Glyph name={resume?'pen':'add'} size={24}/>} onClick={resume||newDraft}>
      <span className="create-label">{resume?resumeLabel:label}</span>
    </Button>
  </div>;
}
