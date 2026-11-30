export const mandatoryCheckboxMessage='This must be ticked before you can proceed.';

// Preserve native constraint validation and server-side enforcement. Only replace
// the generic browser bubble for unchecked mandatory checkboxes.
export function installMandatoryCheckboxErrors(root){
 const errors=new WeakMap();let sequence=0;
 root.addEventListener('invalid',event=>{
  const input=event.target;
  if(!input.matches?.('input[type="checkbox"][required]')||input.checked)return;
  event.preventDefault();
  if(!errors.has(input)){
   const message=input.ownerDocument.createElement('span');
   message.id='mandatory-checkbox-error-'+(++sequence);
   message.textContent=mandatoryCheckboxMessage;
   message.setAttribute('role','alert');
   message.style.cssText='display:block;color:#a40000;font-weight:600;margin:.4rem 0;';
   const label=input.closest('label')||input;
   const previous={description:input.getAttribute('aria-describedby'),invalid:input.getAttribute('aria-invalid'),outline:input.style.outline};
   label.insertAdjacentElement('afterend',message);
   input.style.outline='2px solid #a40000';
   input.setAttribute('aria-invalid','true');
   input.setAttribute('aria-describedby',[previous.description,message.id].filter(Boolean).join(' '));
   errors.set(input,{message,previous});
  }
  if(input.form?.querySelector(':invalid')===input)input.focus();
 },true);
 root.addEventListener('change',event=>{
  const input=event.target,state=errors.get(input);if(!state||!input.checked)return;
  state.message.remove();input.style.outline=state.previous.outline;
  for(const [name,value] of [['aria-describedby',state.previous.description],['aria-invalid',state.previous.invalid]]){
   if(value===null)input.removeAttribute(name);else input.setAttribute(name,value);
  }
  errors.delete(input);
 });
}
