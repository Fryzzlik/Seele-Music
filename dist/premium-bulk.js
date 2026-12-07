export function bindBulkPremium(panel,onGranted) {
  const form=panel?.querySelector('[data-premium-bulk]');
  if(!form)return;
  const button=form.querySelector('button');
  const status=form.querySelector('[role="status"]');
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const days=form.elements.days.valueAsNumber;
    if(button.disabled || !form.reportValidity())return;
    if(!window.confirm('Выдать Premium всем активным аккаунтам на выбранный срок?'+' '+days+' '+'дней'))return;
    button.disabled=true;
    status.classList.remove('error');
    status.textContent='Выдаём…';
    try {
      const response=await fetch('/api/premium/grant-all',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({days})});
      if(!response.ok)throw new Error('bulk_grant_failed');
      const {count,until}=await response.json();
      status.textContent='Обновлено аккаунтов'+' · '+count.toLocaleString()+' — '+'Premium до'+' '+new Date(until).toLocaleDateString();
      onGranted?.();
    } catch {
      status.classList.add('error');
      status.textContent='Не удалось подтвердить массовую выдачу Premium.';
    } finally {button.disabled=false;}
  });
}

bindBulkPremium(document.querySelector('.admin-page'));
