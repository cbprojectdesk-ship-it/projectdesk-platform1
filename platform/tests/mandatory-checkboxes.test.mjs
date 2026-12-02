import {test} from 'node:test';
import assert from 'node:assert/strict';
import {installMandatoryCheckboxErrors,mandatoryCheckboxMessage} from '../public/mandatory-checkboxes.js';
function fixture(required=true){
 const handlers={},messages=[],attributes=new Map([['aria-describedby','existing-help']]);
 const root={addEventListener:(name,fn)=>handlers[name]=fn};
 const input={checked:false,style:{outline:'old'},matches:()=>required,getAttribute:n=>attributes.get(n)??null,setAttribute:(n,v)=>attributes.set(n,v),removeAttribute:n=>attributes.delete(n),closest:()=>input,insertAdjacentElement:(_,m)=>messages.push(m),focus(){this.focused=true},form:{querySelector:()=>input},ownerDocument:{createElement:()=>({style:{},setAttribute(){},remove(){this.removed=true}})}};
 installMandatoryCheckboxErrors(root);return{handlers,messages,attributes,input};
}
test('mandatory error is explicit, accessible, red and does not duplicate on repeated attempts',()=>{
 const f=fixture();let prevented=0;for(let i=0;i<2;i++)f.handlers.invalid({target:f.input,preventDefault:()=>prevented++});
 assert.equal(prevented,2);assert.equal(f.messages.length,1);assert.equal(f.messages[0].textContent,mandatoryCheckboxMessage);assert.equal(f.attributes.get('aria-invalid'),'true');assert.match(f.attributes.get('aria-describedby'),/^existing-help mandatory-checkbox-error-/);assert.match(f.input.style.outline,/#a40000/);assert.equal(f.input.focused,true);
 f.input.checked=true;f.handlers.change({target:f.input});assert.equal(f.messages[0].removed,true);assert.equal(f.attributes.get('aria-describedby'),'existing-help');assert.equal(f.attributes.has('aria-invalid'),false);assert.equal(f.input.style.outline,'old');
});
test('optional marketing checkboxes are never made mandatory',()=>{
 const f=fixture(false);f.handlers.invalid({target:f.input,preventDefault:()=>assert.fail('optional checkbox blocked')});assert.equal(f.messages.length,0);
});
test('already checked mandatory boxes are untouched',()=>{
 const f=fixture();f.input.checked=true;f.handlers.invalid({target:f.input,preventDefault:()=>assert.fail('checked checkbox blocked')});assert.equal(f.messages.length,0);
});
