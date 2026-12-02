/* ---------- حساب‌های اشخاص: قرض‌ها، پروفایل، تقسیم هزینه گروهی ---------- */
/* وابستگی: core/*, openDialog, field, num, parseAmount, save, render, state, money, jDate, todayISO, uid, esc, fa */

function ensurePersonsState(){
  if(!Array.isArray(state.people)) state.people = [];
  if(!Array.isArray(state.personLoans)) state.personLoans = [];
  if(!Array.isArray(state.groupEvents)) state.groupEvents = [];
}

function personName(id){
  const p = (state.people||[]).find(x => x.id === id);
  return p ? p.name : '—';
}

function normalizePeople(list){
  if(!Array.isArray(list)) return [];
  return list.filter(p => p && typeof p === 'object' && String(p.name||'').trim()).map(p => ({
    id: String(p.id||uid()).slice(0,80),
    name: String(p.name).trim().slice(0,60),
    note: String(p.note||'').slice(0,200),
    createdAt: /^\d{4}-\d{2}-\d{2}$/.test(String(p.createdAt||'')) ? String(p.createdAt) : todayISO()
  }));
}

function normalizePersonLoans(list){
  if(!Array.isArray(list)) return [];
  return list.filter(l => l && typeof l === 'object' && Array.isArray(l.shares) && l.shares.length).map(l => {
    const shares = l.shares.filter(s => s && s.personId && Number.isFinite(Number(s.initialAmount)) && Number(s.initialAmount) > 0).map(s => {
      const initial = Math.max(1, Math.round(Number(s.initialAmount)));
      let remaining = Math.round(Number(s.remaining));
      if(!Number.isFinite(remaining) || remaining < 0) remaining = initial;
      remaining = Math.min(initial, Math.max(0, remaining));
      return {
        personId: String(s.personId).slice(0,80),
        initialAmount: initial,
        remaining
      };
    });
    if(!shares.length) return null;
    const payments = Array.isArray(l.payments) ? l.payments.filter(p =>
      p && p.personId && Number.isFinite(Number(p.amount)) && Number(p.amount) > 0 &&
      /^\d{4}-\d{2}-\d{2}$/.test(String(p.date||'')) &&
      ['pay','forgive'].includes(p.kind||'pay')
    ).map(p => ({
      id: String(p.id||uid()).slice(0,80),
      personId: String(p.personId).slice(0,80),
      amount: Math.round(Number(p.amount)),
      date: String(p.date),
      note: String(p.note||'').slice(0,160),
      kind: p.kind === 'forgive' ? 'forgive' : 'pay'
    })) : [];
    // بازمحاسبه مانده از پرداخت‌ها اگر تاریخچه وجود دارد
    if(payments.length){
      shares.forEach(s => {
        const paid = payments.filter(p => p.personId === s.personId).reduce((sum,p) => sum + p.amount, 0);
        s.remaining = Math.max(0, s.initialAmount - paid);
      });
    }
    return {
      id: String(l.id||uid()).slice(0,80),
      title: String(l.title||'').trim().slice(0,80),
      direction: l.direction === 'in' ? 'in' : 'out',
      shares,
      dueDate: /^\d{4}-\d{2}-\d{2}$/.test(String(l.dueDate||'')) ? String(l.dueDate) : '',
      notes: String(l.notes||'').slice(0,300),
      payments,
      createdAt: /^\d{4}-\d{2}-\d{2}$/.test(String(l.createdAt||'')) ? String(l.createdAt) : todayISO()
    };
  }).filter(Boolean);
}

function normalizeGroupEvents(list){
  if(!Array.isArray(list)) return [];
  return list.filter(e => e && typeof e === 'object' && String(e.title||'').trim()).map(e => {
    const participantIds = Array.isArray(e.participantIds)
      ? [...new Set(e.participantIds.map(id => String(id).slice(0,80)).filter(Boolean))]
      : [];
    const expenses = Array.isArray(e.expenses) ? e.expenses.filter(x =>
      x && Number.isFinite(Number(x.amount)) && Number(x.amount) > 0 && x.payerId
    ).map(x => ({
      id: String(x.id||uid()).slice(0,80),
      title: String(x.title||'هزینه').trim().slice(0,80),
      amount: Math.round(Number(x.amount)),
      payerId: String(x.payerId).slice(0,80),
      sharePersonIds: Array.isArray(x.sharePersonIds) && x.sharePersonIds.length
        ? [...new Set(x.sharePersonIds.map(id => String(id).slice(0,80)))]
        : null,
      note: String(x.note||'').slice(0,160)
    })) : [];
    const settlements = Array.isArray(e.settlements) ? e.settlements.filter(s =>
      s && s.fromId && s.toId && Number.isFinite(Number(s.amount)) && Number(s.amount) > 0 &&
      /^\d{4}-\d{2}-\d{2}$/.test(String(s.date||''))
    ).map(s => ({
      id: String(s.id||uid()).slice(0,80),
      fromId: String(s.fromId).slice(0,80),
      toId: String(s.toId).slice(0,80),
      amount: Math.round(Number(s.amount)),
      date: String(s.date),
      note: String(s.note||'').slice(0,160)
    })) : [];
    return {
      id: String(e.id||uid()).slice(0,80),
      title: String(e.title).trim().slice(0,80),
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(e.date||'')) ? String(e.date) : todayISO(),
      participantIds,
      expenses,
      settlements,
      notes: String(e.notes||'').slice(0,300),
      createdAt: /^\d{4}-\d{2}-\d{2}$/.test(String(e.createdAt||'')) ? String(e.createdAt) : todayISO()
    };
  });
}

/* ---------- محاسبات قرض ---------- */
function loanTotals(loan){
  const initial = (loan.shares||[]).reduce((s,x) => s + x.initialAmount, 0);
  const remaining = (loan.shares||[]).reduce((s,x) => s + x.remaining, 0);
  const payments = loan.payments || [];
  const paidActual = payments.filter(p => p.kind !== 'forgive').reduce((s,p) => s + p.amount, 0);
  const forgiven = payments.filter(p => p.kind === 'forgive').reduce((s,p) => s + p.amount, 0);
  const paid = initial - remaining; // کل کاهش مانده (پرداخت + بخشودگی)
  return { initial, remaining, paid, paidActual, forgiven };
}

function loanStatus(loan){
  const { remaining, initial } = loanTotals(loan);
  if(remaining <= 0) return 'settled';
  if(!loan.dueDate) return remaining < initial ? 'partial' : 'no_due';
  const days = typeof daysUntilISO === 'function' ? daysUntilISO(loan.dueDate) : null;
  if(days !== null && days < 0) return 'overdue';
  if(days !== null && days === 0) return 'due_today';
  if(days !== null && days <= 7) return 'upcoming';
  return remaining < initial ? 'partial' : 'open';
}

const LOAN_STATUS_LABEL = {
  settled: 'تسویه‌شده',
  overdue: 'سررسید گذشته',
  due_today: 'سررسید امروز',
  upcoming: 'نزدیک موعد',
  partial: 'پرداخت جزئی',
  no_due: 'بدون موعد',
  open: 'باز'
};

function loanDirectionLabel(dir){
  return dir === 'in' ? 'بدهی من' : 'طلب من';
}

/* ---------- محاسبات رویداد گروهی ---------- */
function eventBalances(ev){
  const bal = {};
  (ev.participantIds||[]).forEach(id => { bal[id] = 0; });
  (ev.expenses||[]).forEach(ex => {
    const shareIds = (ex.sharePersonIds && ex.sharePersonIds.length)
      ? ex.sharePersonIds
      : (ev.participantIds||[]);
    if(!shareIds.length) return;
    const each = Math.floor(ex.amount / shareIds.length);
    let leftover = ex.amount - each * shareIds.length;
    shareIds.forEach((id, i) => {
      if(!bal.hasOwnProperty(id)) bal[id] = 0;
      bal[id] -= each + (i < leftover ? 1 : 0);
    });
    if(!bal.hasOwnProperty(ex.payerId)) bal[ex.payerId] = 0;
    bal[ex.payerId] += ex.amount;
  });
  (ev.settlements||[]).forEach(s => {
    if(!bal.hasOwnProperty(s.fromId)) bal[s.fromId] = 0;
    if(!bal.hasOwnProperty(s.toId)) bal[s.toId] = 0;
    bal[s.fromId] += s.amount;
    bal[s.toId] -= s.amount;
  });
  return bal;
}

/** پیشنهاد تهاتر ساده: بدهکاران به طلبکاران (حداقل پرداخت) */
function suggestSettlements(bal){
  const debtors = [];
  const creditors = [];
  Object.entries(bal).forEach(([id, v]) => {
    const n = Math.round(v);
    if(n < -0.5) debtors.push({ id, amount: -n });
    else if(n > 0.5) creditors.push({ id, amount: n });
  });
  debtors.sort((a,b) => b.amount - a.amount);
  creditors.sort((a,b) => b.amount - a.amount);
  const suggestions = [];
  let i = 0, j = 0;
  while(i < debtors.length && j < creditors.length){
    const pay = Math.min(debtors[i].amount, creditors[j].amount);
    if(pay > 0){
      suggestions.push({ fromId: debtors[i].id, toId: creditors[j].id, amount: pay });
      debtors[i].amount -= pay;
      creditors[j].amount -= pay;
    }
    if(debtors[i].amount <= 0) i++;
    if(creditors[j].amount <= 0) j++;
  }
  return suggestions;
}

function eventIsSettled(ev){
  const bal = eventBalances(ev);
  return Object.values(bal).every(v => Math.abs(Math.round(v)) < 1);
}

/* ---------- صفحات اصلی ---------- */
function renderPersonsHub(){
  ensurePersonsState();
  const people = state.people;
  const loans = state.personLoans;
  const events = state.groupEvents;
  const receivables = loans.filter(l => l.direction === 'out');
  const payables = loans.filter(l => l.direction === 'in');
  const recvSum = receivables.reduce((s,l) => s + loanTotals(l).remaining, 0);
  const paySum = payables.reduce((s,l) => s + loanTotals(l).remaining, 0);
  const openEvents = events.filter(e => !eventIsSettled(e)).length;

  $('#app').innerHTML = `
  <section class="mb-6">
    <p class="text-sm font-bold" style="color:var(--primary)">روابط مالی بین افراد</p>
    <h1 class="text-2xl md:text-3xl font-bold mt-2">حساب‌های اشخاص</h1>
    <p class="muted mt-3 leading-8">قرض‌ها و مطالبات، دفترچه اشخاص و تقسیم هزینه‌های گروهی (سفر، دورهمی و …). این بخش از درآمد و هزینه ماهانه کاملاً جداست تا گزارش‌های اصلی خراب نشوند.</p>
  </section>

  <div class="grid sm:grid-cols-3 gap-3 mb-6">
    <div class="card"><p class="muted text-xs">مجموع مطالبات باقی‌مانده</p><p class="text-xl font-bold mt-1" style="color:var(--primary)">${money(recvSum)}</p></div>
    <div class="card"><p class="muted text-xs">مجموع بدهی‌های باقی‌مانده</p><p class="text-xl font-bold mt-1">${money(paySum)}</p></div>
    <div class="card"><p class="muted text-xs">اشخاص · رویداد باز</p><p class="text-xl font-bold mt-1">${fa(people.length)} · ${fa(openEvents)}</p></div>
  </div>

  <div class="grid gap-3 sm:grid-cols-2 mb-6">
    <a href="#persons-loans" class="card block hover:shadow-md transition">
      <div class="flex items-start gap-3">
        <span class="text-2xl">🤝</span>
        <div><h2 class="font-bold text-lg">قرض‌ها و مطالبات</h2>
          <p class="muted text-sm mt-1 leading-7">پول قرض‌داده‌شده و قرض‌گرفته‌شده، پرداخت جزئی و سررسید.</p>
          <p class="text-xs mt-2" style="color:var(--primary)">${fa(loans.length)} قرض · ${fa(receivables.length)} طلب · ${fa(payables.length)} بدهی</p>
        </div>
      </div>
    </a>
    <a href="#persons-people" class="card block hover:shadow-md transition">
      <div class="flex items-start gap-3">
        <span class="text-2xl">👥</span>
        <div><h2 class="font-bold text-lg">مدیریت اشخاص</h2>
          <p class="muted text-sm mt-1 leading-7">دفترچه اشخاص و مشاهده سوابق مالی هر فرد.</p>
          <p class="text-xs mt-2" style="color:var(--primary)">${fa(people.length)} نفر ثبت‌شده</p>
        </div>
      </div>
    </a>
    <a href="#persons-events" class="card block hover:shadow-md transition sm:col-span-2">
      <div class="flex items-start gap-3">
        <span class="text-2xl">🧳</span>
        <div><h2 class="font-bold text-lg">تقسیم هزینه‌های گروهی</h2>
          <p class="muted text-sm mt-1 leading-7">سفر، دورهمی، رستوران و خرید مشترک — چند پرداخت‌کننده و تسویه هوشمند.</p>
          <p class="text-xs mt-2" style="color:var(--primary)">${fa(events.length)} رویداد · ${fa(openEvents)} باز</p>
        </div>
      </div>
    </a>
  </div>

  <div class="card">
    <h2 class="font-bold mb-2">شروع سریع</h2>
    <div class="flex flex-wrap gap-2">
      <button type="button" class="btn text-sm" data-act="person-add">+ شخص جدید</button>
      <button type="button" class="btn-ghost text-sm" data-act="loan-add">+ ثبت قرض</button>
      <button type="button" class="btn-ghost text-sm" data-act="event-add">+ رویداد گروهی</button>
    </div>
    <p class="muted text-xs mt-3 leading-6">قرض دادن = ایجاد طلب (نه هزینه). قرض گرفتن = ایجاد بدهی (نه درآمد). بازپرداخت فقط مانده را کم می‌کند.</p>
  </div>`;
}

function renderPersonsLoans(){
  ensurePersonsState();
  const loans = state.personLoans.slice().sort((a,b) => (b.createdAt||'').localeCompare(a.createdAt||''));
  const filter = (location.hash.split('?')[1] || '').replace('dir=','') || 'all';
  const filtered = filter === 'out' ? loans.filter(l => l.direction==='out')
    : filter === 'in' ? loans.filter(l => l.direction==='in')
    : loans;

  $('#app').innerHTML = `
  <section class="mb-4">
    <a href="#persons" class="text-sm muted">← حساب‌های اشخاص</a>
    <div class="flex flex-wrap items-center justify-between gap-2 mt-2">
      <h1 class="text-2xl font-bold">قرض‌ها و مطالبات</h1>
      <button type="button" class="btn text-sm" data-act="loan-add">+ قرض جدید</button>
    </div>
    <div class="flex flex-wrap gap-2 mt-3">
      <a href="#persons-loans" class="btn-ghost text-sm ${filter==='all'?'on':''}">همه</a>
      <a href="#persons-loans?dir=out" class="btn-ghost text-sm ${filter==='out'?'on':''}">مطالبات (قرض داده‌ام)</a>
      <a href="#persons-loans?dir=in" class="btn-ghost text-sm ${filter==='in'?'on':''}">بدهی‌ها (قرض گرفته‌ام)</a>
    </div>
  </section>
  ${filtered.length ? `<div class="space-y-3">
    ${filtered.map(l => {
      const t = loanTotals(l);
      const st = loanStatus(l);
      const names = (l.shares||[]).map(s => personName(s.personId)).join('، ');
      return `<article class="card">
        <div class="flex justify-between items-start gap-2">
          <div class="min-w-0">
            <p class="text-xs font-bold" style="color:var(--primary)">${loanDirectionLabel(l.direction)}</p>
            <h2 class="font-bold text-lg mt-0.5 break-words">${esc(l.title || names || 'قرض')}</h2>
            <p class="muted text-sm mt-1">${esc(names)}</p>
          </div>
          <span class="pill shrink-0">${LOAN_STATUS_LABEL[st]||st}</span>
        </div>
        <div class="mt-3 flex flex-wrap gap-4 text-sm">
          <div><span class="muted">مانده</span><br><b>${money(t.remaining)}</b></div>
          <div><span class="muted">اولیه</span><br>${money(t.initial)}</div>
          <div><span class="muted">پرداخت واقعی</span><br>${money(t.paidActual)}</div>
          ${t.forgiven ? `<div><span class="muted">بخشودگی</span><br>${money(t.forgiven)}</div>` : ''}
          ${l.dueDate ? `<div><span class="muted">سررسید</span><br>${jDate(l.dueDate)}</div>` : '<div><span class="muted">سررسید</span><br>بدون موعد</div>'}
        </div>
        <div class="flex flex-wrap gap-2 mt-4">
          <a href="#loan-${esc(l.id)}" class="btn text-sm">جزئیات و پرداخت</a>
          <button type="button" class="btn-ghost text-sm" data-act="loan-edit" data-id="${esc(l.id)}">ویرایش</button>
          <button type="button" class="muted text-sm" data-act="loan-del" data-id="${esc(l.id)}">حذف</button>
        </div>
      </article>`;
    }).join('')}
  </div>` : `<div class="card empty">
    <p class="text-2xl">🤝</p>
    <p class="font-bold text-sm mt-1">قرضی ثبت نشده</p>
    <p class="muted text-sm mt-1 leading-7">اول شخص بسازید، بعد قرض را ثبت کنید. چند قرض مستقل برای یک نفر و چند نفر در یک قرض پشتیبانی می‌شود.</p>
    <button type="button" class="btn mt-3 text-sm" data-act="loan-add">ثبت اولین قرض</button>
  </div>`}`;
}

function renderLoanDetail(loanId){
  ensurePersonsState();
  const loan = state.personLoans.find(l => l.id === loanId);
  if(!loan){
    $('#app').innerHTML = `<div class="card"><p>قرض پیدا نشد.</p><a href="#persons-loans" class="btn mt-3 inline-block">بازگشت</a></div>`;
    return;
  }
  const t = loanTotals(loan);
  const st = loanStatus(loan);
  const pays = (loan.payments||[]).slice().sort((a,b) => (b.date||'').localeCompare(a.date||''));

  $('#app').innerHTML = `
  <section class="mb-4">
    <a href="#persons-loans" class="text-sm muted">← قرض‌ها و مطالبات</a>
    <div class="flex flex-wrap items-start justify-between gap-2 mt-2">
      <div>
        <p class="text-xs font-bold" style="color:var(--primary)">${loanDirectionLabel(loan.direction)}</p>
        <h1 class="text-2xl font-bold mt-1">${esc(loan.title || 'جزئیات قرض')}</h1>
      </div>
      <span class="pill">${LOAN_STATUS_LABEL[st]||st}</span>
    </div>
  </section>

  <div class="grid sm:grid-cols-2 md:grid-cols-4 gap-3 mb-4">
    <div class="card"><p class="muted text-xs">مبلغ اولیه</p><p class="text-xl font-bold mt-1">${money(t.initial)}</p></div>
    <div class="card"><p class="muted text-xs">پرداخت واقعی</p><p class="text-xl font-bold mt-1" style="color:var(--primary)">${money(t.paidActual)}</p></div>
    <div class="card"><p class="muted text-xs">بخشودگی</p><p class="text-xl font-bold mt-1">${money(t.forgiven)}</p></div>
    <div class="card"><p class="muted text-xs">مانده</p><p class="text-xl font-bold mt-1">${money(t.remaining)}</p></div>
  </div>

  <div class="card mb-4">
    <h2 class="font-bold mb-3">سهم اشخاص</h2>
    <p class="muted text-xs mb-3 leading-6">هر شخص در این قرض سهم و مانده مستقل دارد. پرداخت یا بخشودگی فقط روی همان شخص اثر می‌گذارد.</p>
    ${(loan.shares||[]).map(s => {
      const personPays = pays.filter(p => p.personId === s.personId);
      const pActual = personPays.filter(p => p.kind !== 'forgive').reduce((sum,p) => sum + p.amount, 0);
      const pForgive = personPays.filter(p => p.kind === 'forgive').reduce((sum,p) => sum + p.amount, 0);
      return `
      <div class="flex justify-between items-center py-2 gap-2" style="border-bottom:1px solid var(--border)">
        <div class="min-w-0">
          <a href="#person-${esc(s.personId)}" class="font-bold text-sm">${esc(personName(s.personId))}</a>
          <p class="muted text-xs mt-0.5">اولیه ${money(s.initialAmount)} · پرداخت ${money(pActual)} · بخشودگی ${money(pForgive)} · مانده ${money(s.remaining)}</p>
        </div>
        ${s.remaining > 0 ? `<button type="button" class="btn text-xs shrink-0" data-act="loan-pay" data-id="${esc(loan.id)}" data-pid="${esc(s.personId)}">ثبت پرداخت</button>` : `<span class="text-xs shrink-0" style="color:var(--primary)">تسویه</span>`}
      </div>`;
    }).join('')}
    ${loan.dueDate ? `<p class="muted text-sm mt-3">سررسید: ${jDate(loan.dueDate)}</p>` : `<p class="muted text-sm mt-3">بدون موعد سررسید</p>`}
    ${loan.notes ? `<p class="text-sm mt-2 leading-7">${esc(loan.notes)}</p>` : ''}
    <div class="flex flex-wrap gap-2 mt-4">
      <button type="button" class="btn-ghost text-sm" data-act="loan-edit" data-id="${esc(loan.id)}">ویرایش قرض</button>
      <button type="button" class="btn-ghost text-sm" data-act="loan-pay" data-id="${esc(loan.id)}">پرداخت / بخشودگی</button>
    </div>
  </div>

  <div class="card">
    <h2 class="font-bold mb-3">تاریخچه پرداخت‌ها و بخشودگی‌ها</h2>
    ${pays.length ? pays.map(p => `
      <div class="flex justify-between text-sm py-2 gap-2" style="border-bottom:1px solid var(--border)">
        <div>
          <b>${esc(personName(p.personId))}</b>
          <span class="muted"> · ${jDate(p.date)} · ${p.kind==='forgive'?'بخشودگی':'پرداخت واقعی'}</span>
          ${p.note ? `<p class="muted text-xs mt-0.5">${esc(p.note)}</p>` : ''}
        </div>
        <span class="font-bold shrink-0">${money(p.amount)}</span>
      </div>`).join('') : `<p class="muted text-sm">هنوز پرداخت یا بخشودگی ثبت نشده.</p>`}
  </div>`;
}

function renderPersonsPeople(){
  ensurePersonsState();
  const people = state.people.slice().sort((a,b) => a.name.localeCompare(b.name, 'fa'));

  $('#app').innerHTML = `
  <section class="mb-4">
    <a href="#persons" class="text-sm muted">← حساب‌های اشخاص</a>
    <div class="flex flex-wrap items-center justify-between gap-2 mt-2">
      <h1 class="text-2xl font-bold">مدیریت اشخاص</h1>
      <button type="button" class="btn text-sm" data-act="person-add">+ شخص جدید</button>
    </div>
    <p class="muted text-sm mt-2 leading-7">هر شخص یک پروفایل دارد؛ قرض‌ها و رویدادهای گروهی مرتبط در همان‌جا دیده می‌شوند.</p>
  </section>
  ${people.length ? `<div class="space-y-2">
    ${people.map(p => {
      const relatedLoans = state.personLoans.filter(l => (l.shares||[]).some(s => s.personId === p.id));
      const recv = relatedLoans.filter(l => l.direction==='out').reduce((s,l) => {
        const sh = l.shares.find(x => x.personId === p.id);
        return s + (sh ? sh.remaining : 0);
      }, 0);
      const pay = relatedLoans.filter(l => l.direction==='in').reduce((s,l) => {
        const sh = l.shares.find(x => x.personId === p.id);
        return s + (sh ? sh.remaining : 0);
      }, 0);
      return `<article class="card flex flex-wrap items-center justify-between gap-3">
        <div class="min-w-0">
          <a href="#person-${esc(p.id)}" class="font-bold text-lg">${esc(p.name)}</a>
          ${p.note ? `<p class="muted text-xs mt-0.5">${esc(p.note)}</p>` : ''}
          <p class="text-xs mt-1 muted">طلب باقی: ${money(recv)} · بدهی باقی: ${money(pay)}</p>
        </div>
        <div class="flex gap-2 shrink-0">
          <a href="#person-${esc(p.id)}" class="btn-ghost text-sm">پروفایل</a>
          <button type="button" class="btn-ghost text-sm" data-act="person-edit" data-id="${esc(p.id)}">ویرایش</button>
          <button type="button" class="muted text-sm" data-act="person-del" data-id="${esc(p.id)}">حذف</button>
        </div>
      </article>`;
    }).join('')}
  </div>` : `<div class="card empty">
    <p class="text-2xl">👥</p>
    <p class="font-bold text-sm mt-1">هنوز شخصی ثبت نشده</p>
    <p class="muted text-sm mt-1 leading-7">اول اشخاص را اضافه کنید تا بتوانید قرض و رویداد گروهی ثبت کنید.</p>
    <button type="button" class="btn mt-3 text-sm" data-act="person-add">افزودن شخص</button>
  </div>`}`;
}

function renderPersonProfile(personId){
  ensurePersonsState();
  const person = state.people.find(p => p.id === personId);
  if(!person){
    $('#app').innerHTML = `<div class="card"><p>شخص پیدا نشد.</p><a href="#persons-people" class="btn mt-3 inline-block">بازگشت</a></div>`;
    return;
  }
  const loans = state.personLoans.filter(l => (l.shares||[]).some(s => s.personId === personId));
  const events = state.groupEvents.filter(e => (e.participantIds||[]).includes(personId));
  let recvRem = 0, payRem = 0, recvInit = 0, payInit = 0;
  let paidActual = 0, forgiven = 0;
  loans.forEach(l => {
    const sh = l.shares.find(s => s.personId === personId);
    if(!sh) return;
    if(l.direction === 'out'){ recvRem += sh.remaining; recvInit += sh.initialAmount; }
    else { payRem += sh.remaining; payInit += sh.initialAmount; }
    (l.payments||[]).filter(p => p.personId === personId).forEach(p => {
      if(p.kind === 'forgive') forgiven += p.amount;
      else paidActual += p.amount;
    });
  });

  // تاریخچه پرداخت‌های این شخص از همه قرض‌ها
  const payHistory = [];
  loans.forEach(l => {
    (l.payments||[]).filter(p => p.personId === personId).forEach(p => {
      payHistory.push({
        ...p,
        loanId: l.id,
        loanTitle: l.title || loanDirectionLabel(l.direction),
        direction: l.direction
      });
    });
  });
  payHistory.sort((a,b) => (b.date||'').localeCompare(a.date||''));

  $('#app').innerHTML = `
  <section class="mb-4">
    <a href="#persons-people" class="text-sm muted">← مدیریت اشخاص</a>
    <h1 class="text-2xl font-bold mt-2">${esc(person.name)}</h1>
    ${person.note ? `<p class="muted text-sm mt-1">${esc(person.note)}</p>` : ''}
    <p class="muted text-xs mt-2">پروفایل مالی این شخص — قرض‌ها، پرداخت‌ها و رویدادهای گروهی مرتبط</p>
  </section>

  <div class="grid sm:grid-cols-2 gap-3 mb-4">
    <div class="card"><p class="muted text-xs">مجموع طلب باقی‌مانده از این شخص</p><p class="text-xl font-bold mt-1" style="color:var(--primary)">${money(recvRem)}</p><p class="text-xs muted mt-1">از ${money(recvInit)} اولیه</p></div>
    <div class="card"><p class="muted text-xs">مجموع بدهی باقی‌مانده به این شخص</p><p class="text-xl font-bold mt-1">${money(payRem)}</p><p class="text-xs muted mt-1">از ${money(payInit)} اولیه</p></div>
  </div>
  ${(paidActual || forgiven) ? `<div class="grid sm:grid-cols-2 gap-3 mb-4">
    <div class="card"><p class="muted text-xs">مجموع پرداخت واقعی ثبت‌شده</p><p class="text-lg font-bold mt-1">${money(paidActual)}</p></div>
    <div class="card"><p class="muted text-xs">مجموع بخشودگی ثبت‌شده</p><p class="text-lg font-bold mt-1">${money(forgiven)}</p></div>
  </div>` : ''}

  <div class="card mb-4">
    <div class="flex justify-between items-center mb-3">
      <h2 class="font-bold">قرض‌های مرتبط</h2>
      <button type="button" class="btn-ghost text-sm" data-act="loan-add" data-pid="${esc(personId)}">+ قرض</button>
    </div>
    <p class="muted text-xs mb-2 leading-6">هر قرض مستقل است؛ چند قرض برای یک شخص با هم ادغام نمی‌شوند.</p>
    ${loans.length ? loans.map(l => {
      const sh = l.shares.find(s => s.personId === personId);
      const st = loanStatus(l);
      return `<div class="flex justify-between py-2 gap-2 text-sm" style="border-bottom:1px solid var(--border)">
        <div>
          <a href="#loan-${esc(l.id)}" class="font-bold">${esc(l.title || loanDirectionLabel(l.direction))}</a>
          <p class="muted text-xs">${loanDirectionLabel(l.direction)} · ${LOAN_STATUS_LABEL[st]} · اولیه ${money(sh ? sh.initialAmount : 0)}</p>
        </div>
        <span class="shrink-0">مانده ${money(sh ? sh.remaining : 0)}</span>
      </div>`;
    }).join('') : `<p class="muted text-sm">قرضی با این شخص ثبت نشده.</p>`}
  </div>

  <div class="card mb-4">
    <h2 class="font-bold mb-3">تاریخچه پرداخت و بخشودگی</h2>
    ${payHistory.length ? payHistory.map(p => `
      <div class="flex justify-between text-sm py-2 gap-2" style="border-bottom:1px solid var(--border)">
        <div>
          <a href="#loan-${esc(p.loanId)}" class="font-bold">${esc(p.loanTitle)}</a>
          <span class="muted"> · ${jDate(p.date)} · ${p.kind==='forgive'?'بخشودگی':'پرداخت واقعی'}</span>
          ${p.note ? `<p class="muted text-xs mt-0.5">${esc(p.note)}</p>` : ''}
        </div>
        <span class="font-bold shrink-0">${money(p.amount)}</span>
      </div>`).join('') : `<p class="muted text-sm">هنوز پرداخت یا بخشودگی‌ای ثبت نشده.</p>`}
  </div>

  <div class="card">
    <div class="flex justify-between items-center mb-3">
      <h2 class="font-bold">رویدادهای گروهی</h2>
      <a href="#persons-events" class="btn-ghost text-sm">همه رویدادها</a>
    </div>
    ${events.length ? events.map(e => {
      const bal = eventBalances(e);
      const my = Math.round(bal[personId] || 0);
      return `<div class="flex justify-between py-2 gap-2 text-sm" style="border-bottom:1px solid var(--border)">
        <div>
          <a href="#event-${esc(e.id)}" class="font-bold">${esc(e.title)}</a>
          <p class="muted text-xs">${jDate(e.date)}</p>
        </div>
        <span class="shrink-0">${my > 0 ? 'طلبکار ' + money(my) : my < 0 ? 'بدهکار ' + money(-my) : 'تسویه'}</span>
      </div>`;
    }).join('') : `<p class="muted text-sm">در رویدادی شرکت نداشته.</p>`}
  </div>`;
}

function renderPersonsEvents(){
  ensurePersonsState();
  const events = state.groupEvents.slice().sort((a,b) => (b.date||'').localeCompare(a.date||''));

  $('#app').innerHTML = `
  <section class="mb-4">
    <a href="#persons" class="text-sm muted">← حساب‌های اشخاص</a>
    <div class="flex flex-wrap items-center justify-between gap-2 mt-2">
      <h1 class="text-2xl font-bold">تقسیم هزینه‌های گروهی</h1>
      <button type="button" class="btn text-sm" data-act="event-add">+ رویداد جدید</button>
    </div>
    <p class="muted text-sm mt-2 leading-7">هر رویداد پرونده مستقل دارد. چند پرداخت‌کننده، تقسیم مساوی یا انتخاب افراد برای هر هزینه پشتیبانی می‌شود.</p>
  </section>
  ${events.length ? `<div class="space-y-3">
    ${events.map(e => {
      const total = (e.expenses||[]).reduce((s,x) => s + x.amount, 0);
      const settled = eventIsSettled(e);
      const n = (e.participantIds||[]).length;
      return `<article class="card">
        <div class="flex justify-between items-start gap-2">
          <div>
            <h2 class="font-bold text-lg">${esc(e.title)}</h2>
            <p class="muted text-sm mt-1">${jDate(e.date)} · ${fa(n)} نفر · ${fa((e.expenses||[]).length)} هزینه</p>
          </div>
          <span class="pill">${settled ? 'تسویه‌شده' : 'باز'}</span>
        </div>
        <p class="text-sm mt-2">مجموع هزینه‌ها: <b>${money(total)}</b></p>
        <div class="flex flex-wrap gap-2 mt-3">
          <a href="#event-${esc(e.id)}" class="btn text-sm">جزئیات و تسویه</a>
          <button type="button" class="btn-ghost text-sm" data-act="event-edit" data-id="${esc(e.id)}">ویرایش</button>
          <button type="button" class="muted text-sm" data-act="event-del" data-id="${esc(e.id)}">حذف</button>
        </div>
      </article>`;
    }).join('')}
  </div>` : `<div class="card empty">
    <p class="text-2xl">🧳</p>
    <p class="font-bold text-sm mt-1">رویداد گروهی ثبت نشده</p>
    <p class="muted text-sm mt-1 leading-7">سفر، دورهمی یا خرید مشترک را به‌عنوان یک پرونده جدا ثبت کنید.</p>
    <button type="button" class="btn mt-3 text-sm" data-act="event-add">ساخت رویداد</button>
  </div>`}`;
}

function renderEventDetail(eventId){
  ensurePersonsState();
  const ev = state.groupEvents.find(e => e.id === eventId);
  if(!ev){
    $('#app').innerHTML = `<div class="card"><p>رویداد پیدا نشد.</p><a href="#persons-events" class="btn mt-3 inline-block">بازگشت</a></div>`;
    return;
  }
  const bal = eventBalances(ev);
  const suggestions = suggestSettlements(bal);
  const total = (ev.expenses||[]).reduce((s,x) => s + x.amount, 0);
  const settled = eventIsSettled(ev);

  $('#app').innerHTML = `
  <section class="mb-4">
    <a href="#persons-events" class="text-sm muted">← رویدادهای گروهی</a>
    <div class="flex flex-wrap items-start justify-between gap-2 mt-2">
      <div>
        <h1 class="text-2xl font-bold">${esc(ev.title)}</h1>
        <p class="muted text-sm mt-1">${jDate(ev.date)}</p>
      </div>
      <span class="pill">${settled ? 'تسویه‌شده' : 'باز'}</span>
    </div>
  </section>

  <div class="card mb-4">
    <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
      <h2 class="font-bold">شرکت‌کنندگان</h2>
      <button type="button" class="btn-ghost text-sm" data-act="event-edit" data-id="${esc(ev.id)}">ویرایش افراد / عنوان</button>
    </div>
    <div class="flex flex-wrap gap-2">
      ${(ev.participantIds||[]).map(id => `<span class="pill">${esc(personName(id))}</span>`).join('') || '<span class="muted text-sm">فردی انتخاب نشده</span>'}
    </div>
  </div>

  <div class="card mb-4">
    <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
      <h2 class="font-bold">هزینه‌ها · مجموع ${money(total)}</h2>
      <button type="button" class="btn text-sm" data-act="event-expense" data-id="${esc(ev.id)}">+ هزینه</button>
    </div>
    ${(ev.expenses||[]).length ? (ev.expenses||[]).map(ex => {
      const shareLabel = (ex.sharePersonIds && ex.sharePersonIds.length)
        ? ex.sharePersonIds.map(personName).join('، ')
        : 'همه';
      return `<div class="py-2.5" style="border-bottom:1px solid var(--border)">
        <div class="flex justify-between gap-2 text-sm">
          <div>
            <b>${esc(ex.title)}</b>
            <p class="muted text-xs mt-0.5">پرداخت‌کننده: ${esc(personName(ex.payerId))} · تقسیم بین: ${esc(shareLabel)}</p>
          </div>
          <span class="font-bold shrink-0">${money(ex.amount)}</span>
        </div>
        <button type="button" class="muted text-xs mt-1" data-act="event-expense-del" data-eid="${esc(ev.id)}" data-xid="${esc(ex.id)}">حذف این هزینه</button>
      </div>`;
    }).join('') : `<p class="muted text-sm">هنوز هزینه‌ای ثبت نشده. با «+ هزینه» شروع کنید.</p>`}
  </div>

  <div class="card mb-4">
    <h2 class="font-bold mb-3">مانده نهایی هر نفر</h2>
    <p class="muted text-xs mb-2">مثبت = طلبکار (بیشتر پرداخت کرده) · منفی = بدهکار</p>
    ${Object.keys(bal).length ? Object.entries(bal).map(([id, v]) => {
      const n = Math.round(v);
      return `<div class="flex justify-between text-sm py-1.5">
        <span>${esc(personName(id))}</span>
        <span class="font-bold" style="color:${n>0?'var(--primary)':n<0?'#b45309':'inherit'}">${n>0?'+':''}${money(n)}</span>
      </div>`;
    }).join('') : `<p class="muted text-sm">ابتدا شرکت‌کننده و هزینه اضافه کنید.</p>`}
  </div>

  ${!settled && suggestions.length ? `<div class="card mb-4">
    <h2 class="font-bold mb-2">پیشنهاد تسویه (تهاتر)</h2>
    <p class="muted text-xs mb-3">فقط پیشنهاد است؛ تا وقتی واقعاً پرداخت نشود در سوابق ثبت نمی‌شود.</p>
    ${suggestions.map(s => `
      <div class="flex flex-wrap items-center justify-between gap-2 py-2 text-sm" style="border-bottom:1px solid var(--border)">
        <span>${esc(personName(s.fromId))} ← ${esc(personName(s.toId))} · <b>${money(s.amount)}</b></span>
        <button type="button" class="btn text-xs" data-act="event-settle"
          data-id="${esc(ev.id)}" data-from="${esc(s.fromId)}" data-to="${esc(s.toId)}" data-amount="${s.amount}">ثبت این پرداخت</button>
      </div>`).join('')}
    <button type="button" class="btn-ghost text-sm mt-3" data-act="event-settle-manual" data-id="${esc(ev.id)}">ثبت تسویه دستی</button>
  </div>` : ''}

  <div class="card">
    <h2 class="font-bold mb-3">تسویه‌های ثبت‌شده</h2>
    ${(ev.settlements||[]).length ? (ev.settlements||[]).slice().reverse().map(s => `
      <div class="flex justify-between text-sm py-2 gap-2" style="border-bottom:1px solid var(--border)">
        <div>
          <b>${esc(personName(s.fromId))}</b> به <b>${esc(personName(s.toId))}</b>
          <span class="muted"> · ${jDate(s.date)}</span>
          ${s.note ? `<p class="muted text-xs">${esc(s.note)}</p>` : ''}
        </div>
        <span class="font-bold">${money(s.amount)}</span>
      </div>`).join('') : `<p class="muted text-sm">هنوز تسویه‌ای ثبت نشده.</p>`}
    ${settled ? '' : `<button type="button" class="btn-ghost text-sm mt-3" data-act="event-settle-manual" data-id="${esc(ev.id)}">+ تسویه دستی</button>`}
  </div>`;
}

/* ---------- دیالوگ‌ها ---------- */
function personDialog(editItem){
  ensurePersonsState();
  const isEdit = !!editItem;
  openDialog(
    `<h3 class="font-bold text-lg">${isEdit?'ویرایش شخص':'شخص جدید'}</h3>
     <p class="muted text-sm leading-6">نام برای نمایش در قرض‌ها و رویدادها کافی است. یادداشت اختیاری است.</p>`
    + field('نام', `<input class="inp" name="name" required maxlength="60" value="${esc(isEdit?editItem.name||'':'')}" placeholder="مثلاً علی">`)
    + field('یادداشت (اختیاری)', `<input class="inp" name="note" maxlength="200" value="${esc(isEdit?editItem.note||'':'')}" placeholder="شماره تماس یا توضیح کوتاه">`),
    fd => {
      const name = (fd.get('name')||'').trim();
      const note = (fd.get('note')||'').trim();
      if(!name){ showToast('نام را بنویسید.'); return false; }
      if(isEdit){
        const i = state.people.findIndex(x => x.id === editItem.id);
        if(i >= 0){ state.people[i].name = name; state.people[i].note = note; }
      } else {
        if(state.people.some(p => p.name === name)){
          showToast('شخصی با این نام از قبل هست.'); return false;
        }
        state.people.push({ id: uid(), name, note, createdAt: todayISO() });
      }
      save();
      showToast(isEdit ? 'شخص به‌روز شد.' : 'شخص اضافه شد.');
    }
  );
}

function loanDialog(editItem, preselectPersonId){
  ensurePersonsState();
  if(!state.people.length){
    showToast('اول حداقل یک شخص اضافه کنید.');
    personDialog();
    return;
  }
  const isEdit = !!editItem;

  // ویرایش: فقط مانده و فیلدهای اصلی
  if(isEdit){
    const shareHtml = (editItem.shares||[]).map((s, idx) =>
      field(`مانده ${personName(s.personId)} (اولیه ${money(s.initialAmount)})`, num('rem_'+idx, s.remaining)) +
      `<input type="hidden" name="pid_${idx}" value="${esc(s.personId)}">` +
      `<input type="hidden" name="init_${idx}" value="${s.initialAmount}">`
    ).join('');

    openDialog(
      `<h3 class="font-bold text-lg">ویرایش قرض</h3>
       <p class="muted text-sm leading-6">عنوان، نوع، سررسید و مانده هر شخص قابل تغییر است. برای ثبت پرداخت از دکمه «پرداخت / بخشودگی» استفاده کنید.</p>`
      + field('عنوان (اختیاری)', `<input class="inp" name="title" maxlength="80" value="${esc(editItem.title||'')}" placeholder="مثلاً قرض سفر">`)
      + field('نوع', `<select class="inp" name="direction">
          <option value="out" ${editItem.direction!=='in'?'selected':''}>من قرض داده‌ام (طلب من)</option>
          <option value="in" ${editItem.direction==='in'?'selected':''}>من قرض گرفته‌ام (بدهی من)</option>
        </select>`)
      + shareHtml
      + field('سررسید (اختیاری)', `<input class="inp" name="dueDate" data-jdate value="${esc(editItem.dueDate||'')}" placeholder="خالی = بدون موعد">`)
      + field('یادداشت', `<input class="inp" name="notes" maxlength="300" value="${esc(editItem.notes||'')}">`),
      fd => {
        const title = (fd.get('title')||'').trim();
        const direction = fd.get('direction') === 'in' ? 'in' : 'out';
        const dueRaw = (fd.get('dueDate')||'').trim();
        const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(dueRaw) ? dueRaw : '';
        const notes = (fd.get('notes')||'').trim();
        const shares = (editItem.shares||[]).map((s, idx) => {
          const rem = parseAmount(fd, 'rem_'+idx);
          return {
            personId: s.personId,
            initialAmount: s.initialAmount,
            remaining: rem === null ? s.remaining : Math.min(s.initialAmount, Math.max(0, rem))
          };
        });
        const i = state.personLoans.findIndex(x => x.id === editItem.id);
        if(i >= 0){
          state.personLoans[i] = { ...editItem, title, direction, shares, dueDate, notes };
        }
        save();
        showToast('قرض به‌روز شد.');
      }
    );
    return;
  }

  // ثبت جدید: امکان مبلغ متفاوت برای هر شخص
  const peopleChecks = state.people.map(p => {
    const pre = preselectPersonId === p.id;
    return `<div class="flex flex-wrap items-center gap-2 py-1.5" style="border-bottom:1px solid var(--border)">
      <label class="flex items-center gap-2 text-sm min-w-[7rem]">
        <input type="checkbox" name="pid_${esc(p.id)}" value="${esc(p.id)}" ${pre?'checked':''}>
        ${esc(p.name)}
      </label>
      <input class="inp text-sm flex-1 min-w-[6rem]" name="amt_${esc(p.id)}" type="text" inputmode="numeric" placeholder="مبلغ سهم" value="">
    </div>`;
  }).join('');

  openDialog(
    `<h3 class="font-bold text-lg">ثبت قرض</h3>
     <p class="muted text-sm leading-6">قرض دادن = طلب · قرض گرفتن = بدهی. می‌توانید چند نفر را با مبلغ‌های متفاوت در یک قرض ثبت کنید، یا برای هر نفر قرض مستقل بسازید.</p>`
    + field('عنوان (اختیاری)', `<input class="inp" name="title" maxlength="80" placeholder="مثلاً قرض سفر / قرض اول علی">`)
    + field('نوع', `<select class="inp" name="direction">
        <option value="out" selected>من قرض داده‌ام (طلب من)</option>
        <option value="in">من قرض گرفته‌ام (بدهی من)</option>
      </select>`)
    + `<div class="text-sm"><span class="font-medium">اشخاص و مبلغ هر نفر</span>
       <p class="muted text-xs mt-1 mb-2 leading-6">شخص را تیک بزنید و مبلغ سهم او را بنویسید. مبالغ می‌توانند متفاوت باشند. اگر فقط مبلغ پر شود و تیک نباشد، آن شخص نادیده گرفته می‌شود.</p>
       <div class="max-h-52 overflow-y-auto border rounded p-2" style="border-color:var(--border)">${peopleChecks}</div></div>`
    + field('سررسید (اختیاری)', `<input class="inp" name="dueDate" data-jdate value="" placeholder="خالی = بدون موعد">`)
    + field('یادداشت', `<input class="inp" name="notes" maxlength="300">`),
    fd => {
      const title = (fd.get('title')||'').trim();
      const direction = fd.get('direction') === 'in' ? 'in' : 'out';
      const dueRaw = (fd.get('dueDate')||'').trim();
      const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(dueRaw) ? dueRaw : '';
      const notes = (fd.get('notes')||'').trim();

      const shares = [];
      state.people.forEach(p => {
        const checked = fd.get('pid_' + p.id);
        if(!checked) return;
        const amt = parseAmount(fd, 'amt_' + p.id);
        if(amt === null || amt < 1) return;
        shares.push({
          personId: p.id,
          initialAmount: Math.round(amt),
          remaining: Math.round(amt)
        });
      });
      if(!shares.length){
        showToast('حداقل یک شخص را با مبلغ معتبر انتخاب کنید.');
        return false;
      }
      state.personLoans.push({
        id: uid(),
        title,
        direction,
        shares,
        dueDate,
        notes,
        payments: [],
        createdAt: todayISO()
      });
      save();
      showToast('قرض ثبت شد.');
    }
  );
}

function loanPayDialog(loanId, personId){
  ensurePersonsState();
  const loan = state.personLoans.find(l => l.id === loanId);
  if(!loan){ showToast('قرض پیدا نشد.'); return; }
  const targets = (loan.shares||[]).filter(s => s.remaining > 0);
  if(!targets.length){ showToast('این قرض کاملاً تسویه شده.'); return; }
  const pre = personId || (targets.length === 1 ? targets[0].personId : '');
  const opts = targets.map(s =>
    `<option value="${esc(s.personId)}" ${s.personId===pre?'selected':''}>${esc(personName(s.personId))} · مانده ${money(s.remaining)}</option>`
  ).join('');

  openDialog(
    `<h3 class="font-bold text-lg">ثبت پرداخت یا بخشودگی</h3>
     <p class="muted text-sm leading-6">پرداخت واقعی و بخشودگی جدا ثبت می‌شوند تا مشخص باشد چقدر پول برگشته و چقدر بخشیده شده.</p>`
    + field('شخص', `<select class="inp" name="personId">${opts}</select>`)
    + field('مبلغ', num('amount', ''))
    + field('نوع', `<select class="inp" name="kind">
        <option value="pay">پرداخت واقعی</option>
        <option value="forgive">بخشودگی</option>
      </select>`)
    + field('تاریخ', `<input class="inp" name="date" data-jdate value="${todayISO()}">`)
    + field('توضیح (اختیاری)', `<input class="inp" name="note" maxlength="160">`),
    fd => {
      const pid = fd.get('personId');
      const amount = parseAmount(fd, 'amount');
      const kind = fd.get('kind') === 'forgive' ? 'forgive' : 'pay';
      const dateRaw = (fd.get('date')||'').trim();
      const date = /^\d{4}-\d{2}-\d{2}$/.test(dateRaw) ? dateRaw : todayISO();
      const note = (fd.get('note')||'').trim();
      const share = loan.shares.find(s => s.personId === pid);
      if(!share){ showToast('شخص در این قرض نیست.'); return false; }
      if(amount === null || amount < 1){ showToast('مبلغ نامعتبر است.'); return false; }
      if(amount > share.remaining){ showToast('مبلغ از مانده بیشتر است.'); return false; }
      share.remaining = Math.max(0, share.remaining - amount);
      if(!loan.payments) loan.payments = [];
      loan.payments.push({ id: uid(), personId: pid, amount, date, note, kind });
      save();
      showToast(kind === 'forgive' ? 'بخشودگی ثبت شد.' : 'پرداخت ثبت شد.');
    }
  );
}

function eventDialog(editItem){
  ensurePersonsState();
  if(!state.people.length){
    showToast('اول حداقل دو شخص اضافه کنید.');
    personDialog();
    return;
  }
  const isEdit = !!editItem;
  const selected = new Set(isEdit ? (editItem.participantIds||[]) : []);
  const checks = state.people.map(p =>
    `<label class="flex items-center gap-2 text-sm py-1"><input type="checkbox" name="pids" value="${esc(p.id)}" ${selected.has(p.id)?'checked':''}> ${esc(p.name)}</label>`
  ).join('');

  openDialog(
    `<h3 class="font-bold text-lg">${isEdit?'ویرایش رویداد':'رویداد گروهی جدید'}</h3>
     <p class="muted text-sm leading-6">هر رویداد پرونده جداست. افراد را انتخاب کنید؛ هزینه‌ها را بعداً در جزئیات اضافه کنید.</p>`
    + field('عنوان', `<input class="inp" name="title" required maxlength="80" value="${esc(isEdit?editItem.title||'':'')}" placeholder="مثلاً سفر شمال">`)
    + field('تاریخ', `<input class="inp" name="date" data-jdate value="${esc(isEdit && editItem.date ? editItem.date : todayISO())}">`)
    + `<div class="text-sm"><span class="font-medium">شرکت‌کنندگان</span><div class="mt-1 max-h-40 overflow-y-auto border rounded p-2" style="border-color:var(--border)">${checks}</div></div>`
    + field('یادداشت', `<input class="inp" name="notes" maxlength="300" value="${esc(isEdit?editItem.notes||'':'')}">`),
    fd => {
      const title = (fd.get('title')||'').trim();
      if(!title){ showToast('عنوان را بنویسید.'); return false; }
      const dateRaw = (fd.get('date')||'').trim();
      const date = /^\d{4}-\d{2}-\d{2}$/.test(dateRaw) ? dateRaw : todayISO();
      const notes = (fd.get('notes')||'').trim();
      const pids = fd.getAll ? fd.getAll('pids') : [];
      const participantIds = (Array.isArray(pids) ? pids : [pids]).filter(Boolean);
      if(participantIds.length < 1){ showToast('حداقل یک نفر را انتخاب کنید.'); return false; }
      if(isEdit){
        const i = state.groupEvents.findIndex(x => x.id === editItem.id);
        if(i >= 0){
          state.groupEvents[i].title = title;
          state.groupEvents[i].date = date;
          state.groupEvents[i].notes = notes;
          state.groupEvents[i].participantIds = participantIds;
        }
      } else {
        state.groupEvents.push({
          id: uid(),
          title, date, notes,
          participantIds,
          expenses: [],
          settlements: [],
          createdAt: todayISO()
        });
      }
      save();
      showToast(isEdit ? 'رویداد به‌روز شد.' : 'رویداد ساخته شد.');
    },
    { wide: true }
  );
}

function eventExpenseDialog(eventId){
  ensurePersonsState();
  const ev = state.groupEvents.find(e => e.id === eventId);
  if(!ev){ showToast('رویداد پیدا نشد.'); return; }
  if(!(ev.participantIds||[]).length){ showToast('اول شرکت‌کننده اضافه کنید.'); return; }
  const payerOpts = (ev.participantIds||[]).map(id =>
    `<option value="${esc(id)}">${esc(personName(id))}</option>`
  ).join('');
  const shareChecks = (ev.participantIds||[]).map(id =>
    `<label class="flex items-center gap-2 text-sm py-0.5"><input type="checkbox" name="share" value="${esc(id)}" checked> ${esc(personName(id))}</label>`
  ).join('');

  openDialog(
    `<h3 class="font-bold text-lg">ثبت هزینه در رویداد</h3>
     <p class="muted text-sm leading-6">پرداخت‌کننده و افرادی که در این هزینه شریک‌اند را مشخص کنید. اگر همه را تیک بزنید = تقسیم مساوی بین همه.</p>`
    + field('عنوان هزینه', `<input class="inp" name="title" required maxlength="80" placeholder="مثلاً هتل">`)
    + field('مبلغ', num('amount', ''))
    + field('پرداخت‌کننده', `<select class="inp" name="payerId">${payerOpts}</select>`)
    + `<div class="text-sm"><span class="font-medium">شرکت در این هزینه</span><div class="mt-1">${shareChecks}</div></div>`
    + field('یادداشت', `<input class="inp" name="note" maxlength="160">`),
    fd => {
      const title = (fd.get('title')||'').trim() || 'هزینه';
      const amount = parseAmount(fd, 'amount');
      const payerId = fd.get('payerId');
      const note = (fd.get('note')||'').trim();
      if(amount === null || amount < 1){ showToast('مبلغ نامعتبر است.'); return false; }
      if(!payerId){ showToast('پرداخت‌کننده را انتخاب کنید.'); return false; }
      let share = fd.getAll ? fd.getAll('share') : [];
      share = (Array.isArray(share) ? share : [share]).filter(Boolean);
      if(!share.length) share = null; // همه
      if(!ev.expenses) ev.expenses = [];
      ev.expenses.push({
        id: uid(),
        title,
        amount,
        payerId,
        sharePersonIds: share && share.length === (ev.participantIds||[]).length ? null : share,
        note
      });
      save();
      showToast('هزینه ثبت شد.');
    }
  );
}

function eventSettleManualDialog(eventId){
  ensurePersonsState();
  const ev = state.groupEvents.find(e => e.id === eventId);
  if(!ev) return;
  const opts = (ev.participantIds||[]).map(id =>
    `<option value="${esc(id)}">${esc(personName(id))}</option>`
  ).join('');
  openDialog(
    `<h3 class="font-bold text-lg">ثبت تسویه دستی</h3>
     <p class="muted text-sm leading-6">فقط وقتی واقعاً پول جابه‌جا شده ثبت کنید. پیشنهاد تهاتر فقط راهنماست.</p>`
    + field('از (بدهکار)', `<select class="inp" name="fromId">${opts}</select>`)
    + field('به (طلبکار)', `<select class="inp" name="toId">${opts}</select>`)
    + field('مبلغ', num('amount', ''))
    + field('تاریخ', `<input class="inp" name="date" data-jdate value="${todayISO()}">`)
    + field('توضیح', `<input class="inp" name="note" maxlength="160">`),
    fd => {
      const fromId = fd.get('fromId');
      const toId = fd.get('toId');
      const amount = parseAmount(fd, 'amount');
      const dateRaw = (fd.get('date')||'').trim();
      const date = /^\d{4}-\d{2}-\d{2}$/.test(dateRaw) ? dateRaw : todayISO();
      const note = (fd.get('note')||'').trim();
      if(!fromId || !toId || fromId === toId){ showToast('فرستنده و گیرنده باید متفاوت باشند.'); return false; }
      if(amount === null || amount < 1){ showToast('مبلغ نامعتبر است.'); return false; }
      if(!ev.settlements) ev.settlements = [];
      ev.settlements.push({ id: uid(), fromId, toId, amount, date, note });
      save();
      showToast('تسویه ثبت شد.');
    }
  );
}

/* ---------- هندلر کلیک‌های این بخش ---------- */
function handlePersonsAct(a, b){
  ensurePersonsState();
  if(a === 'person-add'){ personDialog(); return true; }
  if(a === 'person-edit'){
    const p = state.people.find(x => x.id === b.dataset.id);
    if(p) personDialog(p);
    return true;
  }
  if(a === 'person-del'){
    const id = b.dataset.id;
    const usedLoan = state.personLoans.some(l => (l.shares||[]).some(s => s.personId === id));
    const usedEv = state.groupEvents.some(e => (e.participantIds||[]).includes(id));
    if(usedLoan || usedEv){
      if(!confirm('این شخص در قرض یا رویداد استفاده شده. با حذف، نام در سوابق به «—» تبدیل می‌شود. ادامه؟')) return true;
    } else if(!confirm('این شخص حذف شود؟')) return true;
    state.people = state.people.filter(x => x.id !== id);
    save(); showToast('شخص حذف شد.'); render();
    return true;
  }
  if(a === 'loan-add'){ loanDialog(null, b.dataset.pid || ''); return true; }
  if(a === 'loan-edit'){
    const l = state.personLoans.find(x => x.id === b.dataset.id);
    if(l) loanDialog(l);
    return true;
  }
  if(a === 'loan-del'){
    if(!confirm('این قرض و تاریخچه پرداخت‌هایش حذف شود؟')) return true;
    state.personLoans = state.personLoans.filter(x => x.id !== b.dataset.id);
    save(); showToast('قرض حذف شد.'); render();
    return true;
  }
  if(a === 'loan-pay'){
    loanPayDialog(b.dataset.id, b.dataset.pid || '');
    return true;
  }
  if(a === 'event-add'){ eventDialog(); return true; }
  if(a === 'event-edit'){
    const e = state.groupEvents.find(x => x.id === b.dataset.id);
    if(e) eventDialog(e);
    return true;
  }
  if(a === 'event-del'){
    if(!confirm('این رویداد و همه هزینه‌ها و تسویه‌هایش حذف شود؟')) return true;
    state.groupEvents = state.groupEvents.filter(x => x.id !== b.dataset.id);
    save(); showToast('رویداد حذف شد.'); render();
    return true;
  }
  if(a === 'event-expense'){ eventExpenseDialog(b.dataset.id); return true; }
  if(a === 'event-expense-del'){
    const ev = state.groupEvents.find(x => x.id === b.dataset.eid);
    if(!ev) return true;
    if(!confirm('این هزینه حذف شود؟')) return true;
    ev.expenses = (ev.expenses||[]).filter(x => x.id !== b.dataset.xid);
    save(); showToast('هزینه حذف شد.'); render();
    return true;
  }
  if(a === 'event-settle'){
    const ev = state.groupEvents.find(x => x.id === b.dataset.id);
    if(!ev) return true;
    const amount = Math.round(Number(b.dataset.amount)||0);
    if(amount < 1) return true;
    if(!ev.settlements) ev.settlements = [];
    ev.settlements.push({
      id: uid(),
      fromId: b.dataset.from,
      toId: b.dataset.to,
      amount,
      date: todayISO(),
      note: 'از پیشنهاد تهاتر'
    });
    save(); showToast('تسویه ثبت شد.'); render();
    return true;
  }
  if(a === 'event-settle-manual'){ eventSettleManualDialog(b.dataset.id); return true; }
  return false;
}

/* ---------- مسیریابی صفحات اشخاص ---------- */
function tryRenderPersons(hash){
  const h = (hash || '').split('?')[0];
  if(h === '#persons'){ renderPersonsHub(); return true; }
  if(h === '#persons-loans'){ renderPersonsLoans(); return true; }
  if(h === '#persons-people'){ renderPersonsPeople(); return true; }
  if(h === '#persons-events'){ renderPersonsEvents(); return true; }
  if(h.startsWith('#loan-')){ renderLoanDetail(h.slice(6)); return true; }
  if(h.startsWith('#person-')){ renderPersonProfile(h.slice(8)); return true; }
  if(h.startsWith('#event-')){ renderEventDetail(h.slice(7)); return true; }
  return false;
}

/* یک‌بار نرمال‌سازی پس از تعریف توابع (load در storage قبل از این فایل اجرا شده) */
(function migratePersonsData(){
  try{
    if(typeof state === 'undefined') return;
    state.people = normalizePeople(state.people);
    state.personLoans = normalizePersonLoans(state.personLoans);
    state.groupEvents = normalizeGroupEvents(state.groupEvents);
    if((state.schemaVersion||0) < 6) state.schemaVersion = 6;
  }catch(e){ console.warn('persons migrate', e); }
})();
