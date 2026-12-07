/* Değirmenlikızık Proje — Weekly Reporting v2
 * Uses the existing Supabase client, teacher session, and loaded academic caches.
 * No service-role key or provider secret is exposed to the browser.
 */
(function () {
  'use strict';
  const PAGE_ID = 'reports';
  const TABLES = {
    periods: 'weekly_report_periods',
    returns: 'weekly_permission_returns',
    contacts: 'weekly_parent_contacts',
    reports: 'weekly_student_reports',
    groups: 'weekly_group_reports'
  };
  const state = { period: null, returns: [], contacts: [], reports: [], group: null, busy: false };

  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
  const fmt = value => Number(value || 0).toFixed(2).replace('.', ',');
  const dateOnly = value => String(value || '').slice(0, 10);
  const localDate = date => {
    const y = date.getFullYear(), m = String(date.getMonth() + 1).padStart(2, '0'), d = String(date.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + d;
  };
  const periodForNow = (now = new Date()) => {
    const sunday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay(), 20, 0, 0, 0);
    if (now < sunday) sunday.setDate(sunday.getDate() - 7);
    const end = new Date(sunday);
    end.setDate(end.getDate() + 7);
    end.setHours(16, 30, 0, 0);
    return { starts_at: sunday.toISOString(), ends_at: end.toISOString() };
  };
  const formatDateTime = value => {
    if (!value) return '—';
    return new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' }).format(new Date(value));
  };
  const inPeriodRecord = (row, dateField, period) => {
    const day = dateOnly(row?.[dateField] || row?.created_at);
    const firstDay = dateOnly(period.starts_at), lastDay = dateOnly(period.ends_at);
    if (day < firstDay || day > lastDay) return false;
    // Boundary-day records are time-filtered using their creation timestamp,
    // because the legacy academic tables store the activity date without a time.
    if (row?.created_at && day === firstDay && new Date(row.created_at) < new Date(period.starts_at)) return false;
    if (row?.created_at && day === lastDay && new Date(row.created_at) > new Date(period.ends_at)) return false;
    return true;
  };
  const studentName = id => (cache?.students || []).find(s => s.id === id)?.full_name || 'Öğrenci';
  const reportableEtut = row => {
    const label = String(row?.session_label || '').toLocaleLowerCase('tr-TR');
    const hasData = typeof window.hasStudyData === 'function'
      ? window.hasStudyData(row)
      : Number(row.correct || 0) + Number(row.wrong || 0) + Number(row.blank || 0) + Number(row.total_questions || 0) > 0;
    return hasData && !!label && (!label.includes('serbest') || label.includes('serbest test etüt'));
  };
  const examTotal = exam => Number(exam.total_net ?? exam.net ?? 0);
  const getPeriodRow = async () => {
    const client = supabaseClient;
    const range = periodForNow();
    let { data, error } = await client.from(TABLES.periods).select('*')
      .eq('starts_at', range.starts_at).eq('ends_at', range.ends_at).maybeSingle();
    if (error) throw error;
    if (!data) {
      const created = await client.from(TABLES.periods).insert(range).select('*').single();
      if (created.error) throw created.error;
      data = created.data;
    }
    const now = new Date();
    if (now >= new Date(data.ends_at) && data.status === 'open') {
      const closed = await client.from(TABLES.periods).update({ status: 'closed', closed_at: now.toISOString() }).eq('id', data.id).select('*').single();
      if (!closed.error) data = closed.data;
    }
    return data;
  };
  const setNotice = (message, kind = 'info') => {
    const node = document.getElementById('w2-notice');
    if (node) { node.textContent = message; node.dataset.kind = kind; node.hidden = !message; }
  };
  const injectStyles = () => {
    if (document.getElementById('weekly-report-v2-styles')) return;
    const style = document.createElement('style');
    style.id = 'weekly-report-v2-styles';
    style.textContent = `
      #reports.weekly-report-v2{padding:clamp(12px,2vw,24px)}
      .w2-shell{max-width:1180px;margin:0 auto;color:#1d2d40}
      .w2-hero{padding:24px;border-radius:16px;background:#f3f6fa;border:1px solid #dbe3ec}
      .w2-hero h2{margin:5px 0 8px;font-size:26px;color:#172c45}
      .w2-hero p{margin:0;color:#607083;font-size:13px;line-height:1.55}
      .w2-kicker{font-size:10px;font-weight:800;letter-spacing:1.4px;color:#8a6c43}
      .w2-period{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:18px}
      .w2-period>div,.w2-stat,.w2-card{background:#fff;border:1px solid #e0e6ed;border-radius:12px;padding:14px}
      .w2-period small,.w2-stat small{display:block;color:#758395;font-size:10px;font-weight:700;letter-spacing:.5px}
      .w2-period strong{display:block;margin-top:5px;color:#1c3551;font-size:16px}
      .w2-actions{display:flex;flex-wrap:wrap;gap:9px;margin:16px 0}
      .w2-actions button,.w2-card button{border:0;border-radius:9px;padding:11px 15px;font-weight:700;cursor:pointer;background:#233d5a;color:white}
      .w2-actions button.secondary,.w2-card button.secondary{background:#e9eef4;color:#263c54}
      .w2-actions button:disabled,.w2-card button:disabled{opacity:.55;cursor:not-allowed}
      #w2-notice{padding:11px 13px;border-radius:9px;margin:12px 0;font-size:13px;background:#edf3f8;color:#31465d}
      #w2-notice[data-kind="error"]{background:#fff0ef;color:#8c2c28}
      #w2-notice[data-kind="success"]{background:#edf7f0;color:#23643b}
      .w2-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:14px 0}
      .w2-stat strong{display:block;font-size:23px;color:#1d3550;margin-top:4px}
      .w2-columns{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(260px,.8fr);gap:14px;align-items:start}
      .w2-card{margin-bottom:14px}
      .w2-card h3{margin:0 0 12px;font-size:16px;color:#1c3551}
      .w2-student{padding:13px 0;border-top:1px solid #e9edf2}
      .w2-student:first-child{border-top:0;padding-top:0}
      .w2-student-head{display:flex;align-items:center;justify-content:space-between;gap:10px}
      .w2-student-head strong{font-size:14px}
      .w2-chip{display:inline-block;border-radius:20px;background:#eef2f6;color:#52657a;padding:4px 8px;font-size:10px;font-weight:700}
      .w2-metrics{display:flex;flex-wrap:wrap;gap:7px;margin:9px 0;font-size:11px;color:#53657a}
      .w2-fields{display:grid;grid-template-columns:1fr 1fr;gap:9px}
      .w2-fields label,.w2-contact label{display:block;font-size:10px;color:#68788a;font-weight:800;margin-bottom:5px}
      .w2-fields textarea,.w2-fields input,.w2-fields select,.w2-contact input{width:100%;border:1px solid #d6dee7;border-radius:8px;padding:9px;font:inherit;font-size:12px;box-sizing:border-box;background:#fff;color:#1e2d3d}
      .w2-fields textarea{min-height:74px;resize:vertical}
      .w2-contact-grid{display:grid;grid-template-columns:1.1fr 1fr 1fr;gap:10px}
      .w2-contact{border-top:1px solid #e9edf2;padding:12px 0}
      .w2-checks{display:flex;flex-wrap:wrap;gap:12px;margin:8px 0;font-size:11px;color:#46586b}
      .w2-checks label{display:flex;align-items:center;gap:5px;margin:0;font-weight:500}
      .w2-small{font-size:11px;color:#748294;line-height:1.5}
      .w2-table{width:100%;border-collapse:collapse;font-size:12px}
      .w2-table th,.w2-table td{text-align:left;padding:9px;border-bottom:1px solid #edf0f4}
      .w2-table th{font-size:10px;color:#738194}
      .w2-preview{border:1px solid #e1e7ee;border-radius:10px;padding:14px;margin-top:10px;background:#fbfcfd;max-height:420px;overflow:auto}
      .w2-preview h2{font-size:18px;color:#1b3552}
      .w2-status{font-size:10px;font-weight:800;color:#6c5b35}
      @media(max-width:760px){.w2-columns{grid-template-columns:1fr}.w2-stats{grid-template-columns:repeat(2,minmax(0,1fr))}.w2-contact-grid{grid-template-columns:1fr}.w2-fields{grid-template-columns:1fr}.w2-period{grid-template-columns:1fr}.w2-hero h2{font-size:22px}}
      @media print{.w2-actions,#w2-notice,.w2-contact-section{display:none!important}.w2-card{break-inside:avoid}}
    `;
    document.head.appendChild(style);
  };
  const mount = () => {
    const page = document.getElementById(PAGE_ID);
    if (!page || document.getElementById('weekly-report-v2-root')) return;
    page.classList.add('weekly-report-v2');
    page.innerHTML = `
      <div class="w2-shell" id="weekly-report-v2-root">
        <header class="w2-hero">
          <div class="w2-kicker">DEĞİRMENLİKIZIK PROJE · ÖĞRENCİ İZLEME</div>
          <h2>Haftalık Öğrenci Takip ve Veli Raporu</h2>
          <p>İzin dönüşü, etüt, kitap okuma, devamsızlık ve deneme sonuçları aynı haftalık dönemde birleştirilir. Her öğrenci için öğretmen değerlendirmesi eklenir; veliye gönderim yalnızca öğretmen onayından sonra yapılır.</p>
          <div class="w2-period">
            <div><small>RAPOR DÖNEMİ BAŞLANGICI</small><strong id="w2-start">Yükleniyor…</strong></div>
            <div><small>RAPOR DÖNEMİ BİTİŞİ</small><strong id="w2-end">Yükleniyor…</strong></div>
          </div>
        </header>
        <div id="w2-notice" role="status" hidden></div>
        <div class="w2-actions">
          <button type="button" id="w2-generate">Haftalık raporları oluştur / yenile</button>
          <button type="button" class="secondary" id="w2-save">Değerlendirmeleri kaydet</button>
          <button type="button" id="w2-approve">Öğretmen onayı ver</button>
          <button type="button" class="secondary" id="w2-print-group">Grup raporunu yazdır / PDF</button>
        </div>
        <div class="w2-stats" id="w2-stats"></div>
        <div class="w2-columns">
          <section class="w2-card">
            <h3>Öğrenci bazlı haftalık değerlendirme</h3>
            <p class="w2-small">Her öğrenci için öğretmen görüşü ve gelecek hafta hedefi girilmelidir. Raporlar otomatik olarak kaydedilmez; önce taslak oluşturulur, ardından öğretmen kontrolünden geçer.</p>
            <div id="w2-students"><p class="w2-small">Rapor dönemi yükleniyor…</p></div>
          </section>
          <aside>
            <section class="w2-card">
              <h3>Genel grup değerlendirmesi</h3>
              <div id="w2-group-summary"><p class="w2-small">Grup özeti hazırlanıyor…</p></div>
            </section>
            <section class="w2-card">
              <h3>Gönderim durumu</h3>
              <p class="w2-small">Seçilen kanal: WhatsApp + e-posta. Onaydan sonra gönderim yapılabilmesi için sağlayıcı hesaplarının ve veli iletişim bilgilerinin yapılandırılması gerekir.</p>
              <div class="w2-chip">Sağlayıcı bağlantısı bekleniyor</div>
              <p class="w2-small">Bu aşamada hiçbir veliye otomatik mesaj gönderilmez. Onaylanan raporlar gönderime hazır tutulur; sağlayıcı bağlantısı tamamlandığında kuyruk devreye alınır.</p>
            </section>
          </aside>
        </div>
        <section class="w2-card w2-contact-section">
          <h3>Veli iletişim bilgileri ve izinler</h3>
          <p class="w2-small">E-posta ve WhatsApp için veli iletişim bilgilerini girin. İlgili kanalı etkinleştirmek için velinin o kanaldan rapor almaya onay verdiğini doğrulayın.</p>
          <div id="w2-contacts"><p class="w2-small">İletişim kayıtları yükleniyor…</p></div>
        </section>
        <section class="w2-card">
          <h3>Bu haftanın rapor durumları</h3>
          <div id="w2-history"><p class="w2-small">Henüz rapor oluşturulmadı.</p></div>
        </section>
      </div>`;
    document.getElementById('w2-generate').addEventListener('click', generateReports);
    document.getElementById('w2-save').addEventListener('click', saveEvaluations);
    document.getElementById('w2-approve').addEventListener('click', approveReports);
    document.getElementById('w2-print-group').addEventListener('click', printGroupReport);
    document.getElementById('w2-students').addEventListener('click', event => {
      const returnButton = event.target.closest('[data-save-return]');
      if (returnButton) saveReturn(returnButton.dataset.saveReturn);
      const button = event.target.closest('[data-preview-report]');
      if (button) previewStudent(button.dataset.previewReport);
    });
    document.getElementById('w2-contacts').addEventListener('click', event => {
      const button = event.target.closest('[data-save-contact]');
      if (button) saveContact(button.dataset.saveContact);
    });
  };
  const readRows = async table => {
    const { data, error } = await supabaseClient.from(table).select('*');
    if (error) throw error;
    return data || [];
  };
  const load = async () => {
    const client = supabaseClient;
    const [period, returns, contacts, reports, groups] = await Promise.all([
      getPeriodRow(),
      readRows(TABLES.returns),
      readRows(TABLES.contacts),
      readRows(TABLES.reports),
      readRows(TABLES.groups)
    ]);
    state.period = period;
    state.returns = returns.filter(x => x.period_id === period.id);
    state.contacts = contacts;
    state.reports = reports.filter(x => x.period_id === period.id);
    state.group = groups.find(x => x.period_id === period.id) || null;
    document.getElementById('w2-start').textContent = formatDateTime(period.starts_at);
    document.getElementById('w2-end').textContent = formatDateTime(period.ends_at);
    render();
  };
  const buildStudentPayload = student => {
    const id = student.id, p = state.period;
    const work = (cache.work || []).filter(x => x.student_id === id && inPeriodRecord(x, 'recorded_on', p) && reportableEtut(x));
    const exams = (cache.exams || []).filter(x => x.student_id === id && inPeriodRecord(x, 'exam_date', p)).sort((a,b) => String(a.exam_date || '').localeCompare(String(b.exam_date || '')));
    const books = (cache.books || []).filter(x => x.student_id === id && inPeriodRecord(x, 'recorded_on', p));
    const attendance = (cache.attendance || []).filter(x => x.student_id === id && inPeriodRecord(x, 'attendance_date', p));
    const ret = state.returns.find(x => x.student_id === id) || null;
    const correct = work.reduce((n,x) => n + Number(x.correct || 0), 0);
    const wrong = work.reduce((n,x) => n + Number(x.wrong || 0), 0);
    const blank = work.reduce((n,x) => n + Number(x.blank || 0), 0);
    const questionTarget = work.reduce((n,x) => n + Number(x.target_questions || 0), 0);
    const questions = work.reduce((n,x) => n + Number(x.total_questions || 0), 0);
    const latestExam = exams[exams.length - 1] || null;
    const priorExams = (cache.exams || []).filter(x => x.student_id === id && new Date((x.exam_date || x.created_at || '') + 'T23:59:59') < new Date(p.starts_at)).sort((a,b) => String(a.exam_date || '').localeCompare(String(b.exam_date || '')));
    const previousExam = priorExams[priorExams.length - 1] || null;
    const examDelta = latestExam && previousExam ? examTotal(latestExam) - examTotal(previousExam) : null;
    return {
      student: { id, full_name: student.full_name, grade: student.grade },
      period: { starts_at: p.starts_at, ends_at: p.ends_at },
      permission_return: ret,
      study: { sessions: work.length, correct, wrong, blank, net: correct - wrong / 3, target_questions: questionTarget, completed_questions: questions, by_subject: Object.values(work.reduce((acc,x) => {
        const key = x.subject || 'Diğer';
        if (!acc[key]) acc[key] = { subject:key, sessions:0, correct:0, wrong:0, blank:0, net:0, target_questions:0, completed_questions:0 };
        acc[key].sessions++; acc[key].correct += Number(x.correct || 0); acc[key].wrong += Number(x.wrong || 0); acc[key].blank += Number(x.blank || 0);
        acc[key].net += Number(x.net ?? Number(x.correct || 0) - Number(x.wrong || 0) / 3);
        acc[key].target_questions += Number(x.target_questions || 0); acc[key].completed_questions += Number(x.total_questions || 0);
        return acc;
      }, {})) },
      exams: { count: exams.length, items: exams.map(x => ({ name:x.exam_name || x.name || 'Deneme', date:dateOnly(x.exam_date || x.created_at), total_net:examTotal(x) })), latest_net:latestExam ? examTotal(latestExam) : null, previous_net:previousExam ? examTotal(previousExam) : null, change:examDelta },
      reading: { count:books.length, items:books.map(x => ({ title:x.title || 'Kitap', progress:x.progress || 'Sayfa bilgisi girilmedi', status:x.status || 'Belirtilmedi', date:dateOnly(x.recorded_on || x.created_at) })) },
      attendance: { count:attendance.length, absent:attendance.filter(x => ['Tam gün devamsız','Yarım gün devamsız'].includes(x.status)).length, late:attendance.filter(x => x.status === 'Geç geldi').length, items:attendance.map(x => ({ date:dateOnly(x.attendance_date), status:x.status, note:x.note || '' })) }
    };
  };
  const studentHtml = (payload, evaluation = '', goal = '') => {
    const p = payload, s = p.student, ret = p.permission_return;
    const subjectRows = p.study.by_subject.map(x => '<tr><td>'+esc(x.subject)+'</td><td>'+x.sessions+'</td><td>'+x.correct+' / '+x.wrong+' / '+x.blank+'</td><td>'+fmt(x.net)+'</td><td>'+(x.target_questions ? x.target_questions : '—')+'</td></tr>').join('');
    const examRows = p.exams.items.map(x => '<tr><td>'+esc(x.name)+'</td><td>'+esc(x.date)+'</td><td>'+fmt(x.total_net)+'</td></tr>').join('');
    const bookRows = p.reading.items.map(x => '<tr><td>'+esc(x.title)+'</td><td>'+esc(x.progress)+'</td><td>'+esc(x.status)+'</td></tr>').join('');
    const attendanceRows = p.attendance.items.map(x => '<tr><td>'+esc(x.date)+'</td><td>'+esc(x.status)+'</td><td>'+esc(x.note)+'</td></tr>').join('');
    const returnText = ret ? (ret.return_status === 'absent' ? 'Dönüş yapmadı' : ret.return_status === 'late' ? 'Geç döndü' : 'Zamanında döndü') + ' · ' + (ret.permission_status === 'unpermitted' ? 'İzinsiz' : ret.permission_status === 'permitted' ? 'İzinli' : 'İzin durumu belirtilmedi') + (ret.return_at ? ' · '+formatDateTime(ret.return_at) : '') : 'Dönüş kaydı girilmedi';
    return '<article class="w2-report-print"><header><small>DEĞİRMENLİKIZIK PROJE · HAFTALIK GELİŞİM RAPORU</small><h2>'+esc(s.full_name)+'</h2><p>'+esc(s.grade)+' · '+formatDateTime(p.period.starts_at)+' – '+formatDateTime(p.period.ends_at)+'</p></header>'+
      '<h3>İzin dönüşü</h3><p>'+esc(returnText)+'</p>'+
      '<h3>Etüt takibi</h3><p>'+p.study.sessions+' etüt · '+p.study.correct+' doğru · '+p.study.wrong+' yanlış · '+p.study.blank+' boş · '+fmt(p.study.net)+' net</p>'+
      '<table class="w2-table"><thead><tr><th>Ders</th><th>Etüt</th><th>D/Y/B</th><th>Net</th><th>Soru hedefi</th></tr></thead><tbody>'+(subjectRows||'<tr><td colspan="5">Etüt kaydı yok</td></tr>')+'</tbody></table>'+
      '<h3>Kitap okuma</h3><table class="w2-table"><tbody>'+(bookRows||'<tr><td>Kitap kaydı yok</td></tr>')+'</tbody></table>'+
      '<h3>Devam durumu</h3><p>'+p.attendance.absent+' devamsızlık · '+p.attendance.late+' geç kalma</p><table class="w2-table"><tbody>'+(attendanceRows||'<tr><td>Devam kaydı yok</td></tr>')+'</tbody></table>'+
      '<h3>Deneme sınavı</h3><p>'+(p.exams.count ? p.exams.items.map(x=>esc(x.name)+' · '+esc(x.date)+' · '+fmt(x.total_net)+' net').join('<br>') : 'Bu hafta deneme kaydı yok')+'</p>'+
      '<h3>Öğretmen değerlendirmesi</h3><p>'+esc(evaluation || 'Değerlendirme bekleniyor')+'</p><h3>Gelecek hafta hedefi</h3><p>'+esc(goal || 'Hedef bekleniyor')+'</p></article>';
  };
  const groupPayload = () => {
    const reports = (cache.students || []).map(s => ({ student:s, payload:buildStudentPayload(s) }));
    const total = key => reports.reduce((n,x) => n + Number(x.payload[key] || 0), 0);
    return {
      student_count: reports.length,
      etut_sessions: reports.reduce((n,x)=>n+x.payload.study.sessions,0),
      study_net: reports.reduce((n,x)=>n+x.payload.study.net,0),
      exam_count: reports.reduce((n,x)=>n+x.payload.exams.count,0),
      reading_records: reports.reduce((n,x)=>n+x.payload.reading.count,0),
      absent_records: reports.reduce((n,x)=>n+x.payload.attendance.absent,0),
      late_records: reports.reduce((n,x)=>n+x.payload.attendance.late,0),
      return_on_time: reports.filter(x=>x.payload.permission_return?.return_status==='on_time').length,
      return_late: reports.filter(x=>x.payload.permission_return?.return_status==='late').length,
      return_absent: reports.filter(x=>x.payload.permission_return?.return_status==='absent').length,
      students: reports.map(x=>({ id:x.student.id, full_name:x.student.full_name, grade:x.student.grade, etut_sessions:x.payload.study.sessions, study_net:x.payload.study.net, exams:x.payload.exams.count, latest_exam_net:x.payload.exams.latest_net, reading_records:x.payload.reading.count, absences:x.payload.attendance.absent, late:x.payload.attendance.late }))
    };
  };
  const render = () => {
    const students = cache?.students || [];
    const reports = state.reports;
    const reportMap = new Map(reports.map(x => [x.student_id,x]));
    const payloads = students.map(s => ({ s, p:reportMap.get(s.id) }));
    const completed = reports.filter(x => x.teacher_evaluation?.trim() && x.next_week_goal?.trim()).length;
    const readyContacts = state.contacts.filter(x => (x.email_enabled && x.email && x.email_consent_at) || (x.whatsapp_enabled && x.phone_e164 && x.whatsapp_consent_at)).length;
    document.getElementById('w2-stats').innerHTML = [
      ['ÖĞRENCİ',students.length],['RAPOR OLUŞAN',reports.length],['DEĞERLENDİRME TAMAM',completed],['İLETİŞİMİ HAZIR',readyContacts]
    ].map(x=>'<div class="w2-stat"><small>'+x[0]+'</small><strong>'+x[1]+'</strong></div>').join('');
    document.getElementById('w2-students').innerHTML = payloads.map(({s,p}) => {
      const data = p?.report_payload || (p ? {} : null);
      const study = data?.study || {};
      const reportStatus = p?.status || 'Henüz oluşturulmadı';
      const badge = ({draft:'Taslak',pending_review:'İnceleme bekliyor',approved:'Onaylandı',sent:'Gönderildi',needs_attention:'Kontrol gerekli'})[reportStatus] || reportStatus;
      const ret = state.returns.find(x => x.student_id === s.id) || {};
      const returnTime = ret.return_at ? new Date(ret.return_at).toLocaleTimeString('tr-TR',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Istanbul'}) : '';
      const returnEditor = '<div class="w2-fields"><div><label>PAZAR İZİN DÖNÜŞ DURUMU</label><select data-return-status="'+esc(s.id)+'"><option value="on_time" '+(ret.return_status==='on_time'?'selected':'')+'>Zamanında geldi</option><option value="late" '+(ret.return_status==='late'?'selected':'')+'>Geç geldi</option><option value="absent" '+(ret.return_status==='absent'?'selected':'')+'>Gelmedi</option></select></div><div><label>DÖNÜŞ SAATİ</label><input type="time" data-return-time="'+esc(s.id)+'" value="'+esc(returnTime)+'"></div><div><label>İZİN DURUMU</label><select data-return-permission="'+esc(s.id)+'"><option value="permitted" '+(ret.permission_status==='permitted'?'selected':'')+'>İzinli</option><option value="unpermitted" '+(ret.permission_status==='unpermitted'?'selected':'')+'>İzinsiz</option><option value="not_applicable" '+(ret.permission_status==='not_applicable'?'selected':'')+'>Uygulanamaz</option></select></div><div><label>AÇIKLAMA</label><input data-return-note="'+esc(s.id)+'" value="'+esc(ret.note||'')+'" placeholder="Gerekirse açıklama"></div></div><button type="button" class="secondary" data-save-return="'+esc(s.id)+'">İzin dönüş kaydını kaydet</button>';
      return '<div class="w2-student"><div class="w2-student-head"><strong>'+esc(s.full_name)+'</strong><span class="w2-chip">'+esc(badge)+'</span></div>'+
        '<div class="w2-metrics"><span>Etüt: '+(study.sessions ?? '—')+'</span><span>Net: '+(study.net===undefined?'—':fmt(study.net))+'</span><span>Deneme: '+(data?.exams?.count ?? '—')+'</span><span>Kitap: '+(data?.reading?.count ?? '—')+'</span></div>'+
        returnEditor+
        (p ? '<div class="w2-fields"><div><label>ÖĞRETMEN DEĞERLENDİRMESİ</label><textarea data-evaluation="'+esc(s.id)+'" placeholder="Bu haftaki çalışma disiplini, güçlü yönleri ve eksikleri…">'+esc(p.teacher_evaluation || '')+'</textarea></div><div><label>GELECEK HAFTA HEDEFİ</label><textarea data-goal="'+esc(s.id)+'" placeholder="Öğrencinin gelecek hafta tamamlaması gereken somut hedef…">'+esc(p.next_week_goal || '')+'</textarea></div></div><button type="button" class="secondary" data-preview-report="'+esc(s.id)+'">Rapor önizlemesi</button>' : '<p class="w2-small">Rapor oluşturulmayı bekliyor.</p>')+
        '</div>';
    }).join('') || '<p class="w2-small">Öğrenci kaydı bulunamadı.</p>';
    const g = state.group?.report_payload || groupPayload();
    document.getElementById('w2-group-summary').innerHTML =
      '<div class="w2-metrics"><span>Öğrenci: <b>'+g.student_count+'</b></span><span>Etüt: <b>'+g.etut_sessions+'</b></span><span>Etüt neti: <b>'+fmt(g.study_net)+'</b></span><span>Deneme: <b>'+g.exam_count+'</b></span><span>Kitap: <b>'+g.reading_records+'</b></span><span>Devamsızlık: <b>'+g.absent_records+'</b></span></div>'+
      '<p class="w2-small">İzin dönüşü: '+g.return_on_time+' zamanında · '+g.return_late+' geç · '+g.return_absent+' gelmedi</p>'+
      '<p class="w2-small">Grup raporu, bütün öğrenci kayıtları üzerinden hazırlanır. Öğrenci bazlı raporlardan bağımsız olarak arşivlenir.</p>';
    renderContacts();
    renderHistory();
  };
  const renderContacts = () => {
    const byStudent = new Map(state.contacts.map(x=>[x.student_id,x]));
    document.getElementById('w2-contacts').innerHTML = (cache?.students || []).map(s => {
      const c = byStudent.get(s.id) || {};
      return '<div class="w2-contact" data-contact-row="'+esc(s.id)+'"><strong>'+esc(s.full_name)+'</strong><div class="w2-contact-grid">'+
        '<div><label>VELİ ADI</label><input data-parent-name="'+esc(s.id)+'" value="'+esc(c.parent_name||'')+'" placeholder="Veli adı"></div>'+
        '<div><label>E-POSTA</label><input data-parent-email="'+esc(s.id)+'" type="email" value="'+esc(c.email||'')+'" placeholder="veli@ornek.com"></div>'+
        '<div><label>WHATSAPP TELEFONU (+90…)</label><input data-parent-phone="'+esc(s.id)+'" value="'+esc(c.phone_e164||'')+'" placeholder="+905xxxxxxxxx"></div></div>'+
        '<div class="w2-checks"><label><input type="checkbox" data-email-enabled="'+esc(s.id)+'" '+(c.email_enabled?'checked':'')+'> E-posta etkin</label><label><input type="checkbox" data-email-consent="'+esc(s.id)+'" '+(c.email_consent_at?'checked':'')+'> E-posta izni alındı</label><label><input type="checkbox" data-wa-enabled="'+esc(s.id)+'" '+(c.whatsapp_enabled?'checked':'')+'> WhatsApp etkin</label><label><input type="checkbox" data-wa-consent="'+esc(s.id)+'" '+(c.whatsapp_consent_at?'checked':'')+'> WhatsApp izni alındı</label></div>'+
        '<button type="button" class="secondary" data-save-contact="'+esc(s.id)+'">Veli bilgilerini kaydet</button></div>';
    }).join('') || '<p class="w2-small">Öğrenci bulunamadı.</p>';
  };
  const renderHistory = () => {
    const rows = state.reports.slice().sort((a,b)=>String(a.student_id).localeCompare(String(b.student_id)));
    document.getElementById('w2-history').innerHTML = rows.length
      ? '<table class="w2-table"><thead><tr><th>ÖĞRENCİ</th><th>DURUM</th><th>OLUŞTURULMA</th></tr></thead><tbody>'+rows.map(x=>'<tr><td>'+esc(studentName(x.student_id))+'</td><td>'+esc(x.status)+'</td><td>'+formatDateTime(x.generated_at)+'</td></tr>').join('')+'</tbody></table>'
      : '<p class="w2-small">Bu dönem için henüz rapor oluşturulmadı.</p>';
  };
  const generateReports = async () => {
    if (state.busy) return;
    state.busy = true; setNotice('Haftalık raporlar hazırlanıyor…');
    try {
      await ensureTeacherSession();
      const client = supabaseClient;
      const existing = new Map(state.reports.map(x=>[x.student_id,x]));
      const records = [];
      for (const student of (cache.students || [])) {
        const old = existing.get(student.id);
        if (old?.status === 'sent') { records.push(old); continue; }
        const payload = buildStudentPayload(student);
        const oldEval = old?.teacher_evaluation || '';
        const oldGoal = old?.next_week_goal || '';
        const { data, error } = await client.from(TABLES.reports).upsert({
          period_id:state.period.id, student_id:student.id, report_payload:payload,
          html_snapshot:studentHtml(payload,oldEval,oldGoal),
          teacher_evaluation:oldEval, next_week_goal:oldGoal,
          status:old?.status === 'sent' ? 'sent' : 'draft'
        }, { onConflict:'period_id,student_id' }).select('*').single();
        if (error) throw error;
        records.push(data);
      }
      const gp = groupPayload();
      const { data:group, error:groupError } = await client.from(TABLES.groups).upsert({
        period_id:state.period.id, report_payload:gp, html_snapshot:groupHtml(gp),
        status:'draft'
      }, { onConflict:'period_id' }).select('*').single();
      if (groupError) throw groupError;
      state.reports = records; state.group = group;
      render(); setNotice('Bireysel raporlar ve genel grup raporu oluşturuldu. Öğretmen değerlendirmelerini girip kaydedin.', 'success');
    } catch (error) { console.error(error); setNotice('Raporlar oluşturulamadı: '+error.message,'error'); }
    finally { state.busy = false; }
  };
  const groupHtml = payload => {
    const rows = payload.students.map(x=>'<tr><td>'+esc(x.full_name)+'</td><td>'+esc(x.grade)+'</td><td>'+x.etut_sessions+'</td><td>'+fmt(x.study_net)+'</td><td>'+x.exams+'</td><td>'+x.reading_records+'</td><td>'+x.absences+'</td></tr>').join('');
    return '<header><small>DEĞİRMENLİKIZIK PROJE · GRUP RAPORU</small><h2>Haftalık Grup Gelişim Raporu</h2><p>'+formatDateTime(state.period.starts_at)+' – '+formatDateTime(state.period.ends_at)+'</p></header><p>'+payload.student_count+' öğrenci · '+payload.etut_sessions+' etüt · '+fmt(payload.study_net)+' etüt neti · '+payload.exam_count+' deneme · '+payload.reading_records+' okuma kaydı</p><table class="w2-table"><thead><tr><th>ÖĞRENCİ</th><th>SINIF</th><th>ETÜT</th><th>ETÜT NETİ</th><th>DENEME</th><th>OKUMA</th><th>DEVAMSIZLIK</th></tr></thead><tbody>'+rows+'</tbody></table>';
  };
  const saveEvaluations = async () => {
    if (state.busy) return;
    state.busy = true; setNotice('Öğretmen değerlendirmeleri kaydediliyor…');
    try {
      await ensureTeacherSession();
      const client = supabaseClient;
      for (const report of state.reports) {
        const evaluation = document.querySelector('[data-evaluation="'+report.student_id+'"]')?.value?.trim() || '';
        const goal = document.querySelector('[data-goal="'+report.student_id+'"]')?.value?.trim() || '';
        const payload = report.report_payload;
        const { data, error } = await client.from(TABLES.reports).update({
          teacher_evaluation:evaluation, next_week_goal:goal,
          html_snapshot:studentHtml(payload,evaluation,goal),
          status:report.status === 'sent' ? 'sent' : 'draft', updated_at:new Date().toISOString()
        }).eq('id',report.id).select('*').single();
        if (error) throw error;
        Object.assign(report,data);
      }
      render(); setNotice('Öğretmen değerlendirmeleri kaydedildi. Onay için her öğrenciye yorum ve gelecek hafta hedefi girilmelidir.','success');
    } catch (error) { console.error(error); setNotice('Değerlendirmeler kaydedilemedi: '+error.message,'error'); }
    finally { state.busy = false; }
  };
  const approveReports = async () => {
    if (state.busy) return;
    if (!state.reports.length || state.reports.length !== (cache.students || []).length) {
      setNotice('Önce bütün öğrenciler için haftalık raporları oluşturun.','error'); return;
    }
    const missing = state.reports.filter(x => {
      const evaluation = document.querySelector('[data-evaluation="'+x.student_id+'"]')?.value?.trim() || x.teacher_evaluation || '';
      const goal = document.querySelector('[data-goal="'+x.student_id+'"]')?.value?.trim() || x.next_week_goal || '';
      return !evaluation || !goal;
    });
    if (missing.length) { setNotice(missing.length+' öğrencide öğretmen değerlendirmesi veya gelecek hafta hedefi eksik. Önce kaydedin.','error'); return; }
    if (!confirm('Bütün öğrenci raporlarını öğretmen onayından geçirmek istiyor musunuz? Bu işlem raporları onaylı duruma alır; veli gönderimi sağlayıcı bağlantıları tamamlanınca yapılır.')) return;
    state.busy = true; setNotice('Raporlar onaylanıyor…');
    try {
      await ensureTeacherSession();
      const { data:{ user } } = await supabaseClient.auth.getUser();
      for (const report of state.reports) {
        const evaluation = document.querySelector('[data-evaluation="'+report.student_id+'"]')?.value?.trim() || report.teacher_evaluation;
        const goal = document.querySelector('[data-goal="'+report.student_id+'"]')?.value?.trim() || report.next_week_goal;
        const { data, error } = await supabaseClient.from(TABLES.reports).update({
          teacher_evaluation:evaluation, next_week_goal:goal,
          html_snapshot:studentHtml(report.report_payload,evaluation,goal),
          status:'approved', reviewed_at:new Date().toISOString(), reviewed_by:user.id, updated_at:new Date().toISOString()
        }).eq('id',report.id).select('*').single();
        if (error) throw error;
        Object.assign(report,data);
      }
      if (state.group) {
        const {data,error}=await supabaseClient.from(TABLES.groups).update({status:'approved',reviewed_at:new Date().toISOString(),reviewed_by:user.id,updated_at:new Date().toISOString()}).eq('id',state.group.id).select('*').single();
        if(error)throw error; state.group=data;
      }
      const {error:periodError}=await supabaseClient.from(TABLES.periods).update({status:'approved'}).eq('id',state.period.id);
      if(periodError)throw periodError;
      render();
      setNotice('Öğretmen onayı tamamlandı. WhatsApp ve e-posta gönderimi başlatılıyor…','info');
      const {data:dispatch,error:dispatchError}=await supabaseClient.functions.invoke('dispatch-weekly-reports',{body:{period_id:state.period.id}});
      if(dispatchError){
        setNotice('Raporlar onaylandı ve arşivlendi; ancak veli gönderimi tamamlanamadı. Gönderim bağlantıları veya iletişim izinleri kontrol edilmeli. Ayrıntı: '+dispatchError.message,'error');
      } else if(!dispatch?.success){
        setNotice('Raporlar onaylandı. Gönderim sonuçları kontrol gerektiriyor: '+(dispatch?.failed_channels||0)+' başarısız, '+(dispatch?.skipped_channels||0)+' atlanan kanal.','error');
      } else {
        setNotice('Raporlar onaylandı ve veli gönderimleri tamamlandı. Gönderilen kanal sayısı: '+dispatch.sent_channels+'.','success');
      }
    } catch (error) { console.error(error); setNotice('Onay işlemi tamamlanamadı: '+error.message,'error'); }
    finally { state.busy = false; }
  };
  const saveReturn = async studentId => {
    try {
      await ensureTeacherSession();
      const read = selector => document.querySelector(selector+'="'+studentId+'"]');
      const return_status = read('[data-return-status')?.value || 'on_time';
      const permission_status = read('[data-return-permission')?.value || 'permitted';
      const time = read('[data-return-time')?.value || '';
      const note = read('[data-return-note')?.value?.trim() || null;
      if (return_status !== 'absent' && !time) throw new Error('Geliş veya geç geliş için dönüş saati girin.');
      const day = dateOnly(state.period.starts_at);
      const return_at = return_status === 'absent' ? null : new Date(day+'T'+time+':00').toISOString();
      const payload = {period_id:state.period.id,student_id:studentId,return_status,return_at,permission_status,note,updated_at:new Date().toISOString()};
      const {data,error}=await supabaseClient.from(TABLES.returns).upsert(payload,{onConflict:'period_id,student_id'}).select('*').single();
      if(error)throw error;
      state.returns=state.returns.filter(x=>x.student_id!==studentId).concat(data);
      render(); setNotice(studentName(studentId)+' izin dönüş kaydı kaydedildi.','success');
    } catch(error) { setNotice('İzin dönüş kaydı kaydedilemedi: '+error.message,'error'); }
  };
  const saveContact = async studentId => {
    try {
      await ensureTeacherSession();
      const read = selector => document.querySelector(selector+'="'+studentId+'"]');
      const parent_name = read('[data-parent-name')?.value?.trim() || null;
      const email = read('[data-parent-email')?.value?.trim() || null;
      const phone_e164 = read('[data-parent-phone')?.value?.trim() || null;
      const emailEnabled = !!read('[data-email-enabled')?.checked;
      const emailConsent = !!read('[data-email-consent')?.checked;
      const waEnabled = !!read('[data-wa-enabled')?.checked;
      const waConsent = !!read('[data-wa-consent')?.checked;
      if (emailEnabled && (!email || !emailConsent)) throw new Error('E-posta için adres ve veli izni birlikte gerekli.');
      if (waEnabled && (!phone_e164 || !waConsent)) throw new Error('WhatsApp için telefon ve veli izni birlikte gerekli.');
      const old = state.contacts.find(x=>x.student_id===studentId);
      const payload = {
        student_id:studentId,parent_name,email,phone_e164,
        email_enabled:emailEnabled,whatsapp_enabled:waEnabled,
        email_consent_at:emailConsent ? (old?.email_consent_at || new Date().toISOString()) : null,
        whatsapp_consent_at:waConsent ? (old?.whatsapp_consent_at || new Date().toISOString()) : null,
        updated_at:new Date().toISOString()
      };
      const {data,error}=await supabaseClient.from(TABLES.contacts).upsert(payload,{onConflict:'student_id'}).select('*').single();
      if(error)throw error;
      state.contacts=state.contacts.filter(x=>x.student_id!==studentId).concat(data);
      renderContacts(); setNotice(studentName(studentId)+' veli iletişim bilgileri kaydedildi.','success');
    } catch(error) { setNotice('Veli bilgileri kaydedilemedi: '+error.message,'error'); }
  };
  const previewStudent = studentId => {
    const report = state.reports.find(x=>x.student_id===studentId);
    if (!report) return;
    const html = report.html_snapshot || studentHtml(report.report_payload,report.teacher_evaluation,report.next_week_goal);
    const node = document.getElementById('w2-group-summary');
    node.innerHTML = '<div class="w2-preview">'+html+'</div><div class="w2-actions"><button type="button" id="w2-print-student">Öğrenci raporunu yazdır / PDF</button><button type="button" class="secondary" id="w2-close-preview">Önizlemeyi kapat</button></div>';
    document.getElementById('w2-print-student').addEventListener('click',()=>printHtml('Haftalık Öğrenci Raporu',html));
    document.getElementById('w2-close-preview').addEventListener('click',()=>render());
  };
  const printHtml = (title, body) => {
    const existing = document.getElementById('w2-print-overlay');
    if (existing) existing.remove();
    const style = document.createElement('style');
    style.id = 'w2-print-overlay-style';
    style.textContent = '#w2-print-overlay{position:fixed;inset:0;z-index:99999;overflow:auto;background:#f1f3f6;padding:14px;color:#203044;font:13px Arial,sans-serif}#w2-print-overlay .w2-print-toolbar{position:sticky;top:0;display:flex;gap:8px;justify-content:flex-end;background:#fff;padding:10px;border:1px solid #dce2e9;border-radius:10px;margin:0 auto 12px;max-width:980px}#w2-print-overlay .w2-print-toolbar button{border:0;border-radius:8px;padding:10px 14px;background:#233d5a;color:#fff;font-weight:700}#w2-print-overlay .w2-print-content{max-width:980px;margin:0 auto;background:#fff;padding:24px;border:1px solid #e1e6ec}#w2-print-overlay table{width:100%;border-collapse:collapse}#w2-print-overlay td,#w2-print-overlay th{border-bottom:1px solid #ddd;padding:7px;text-align:left;font-size:11px}#w2-print-overlay h2{color:#1b3552}#w2-print-overlay h3{margin-top:20px;color:#28415e}#w2-print-overlay header{border-bottom:2px solid #b7a078;padding-bottom:12px;margin-bottom:18px}@page{size:A4 portrait;margin:10mm}@media print{body>*:not(#w2-print-overlay){display:none!important}#w2-print-overlay{position:static!important;inset:auto!important;overflow:visible!important;background:#fff!important;padding:0!important}#w2-print-overlay .w2-print-toolbar{display:none!important}#w2-print-overlay .w2-print-content{max-width:none!important;border:0!important;padding:0!important}#w2-print-overlay *{-webkit-print-color-adjust:exact;print-color-adjust:exact}}';
    document.getElementById('w2-print-overlay-style')?.remove();
    document.head.appendChild(style);
    const overlay = document.createElement('div');
    overlay.id = 'w2-print-overlay';
    overlay.innerHTML = '<div class="w2-print-toolbar"><button type="button" id="w2-print-now">Yazdır / PDF kaydet</button><button type="button" id="w2-print-close">Kapat</button></div><main class="w2-print-content">'+body+'</main>';
    document.body.appendChild(overlay);
    const cleanup = () => { overlay.remove(); style.remove(); window.removeEventListener('afterprint',cleanup); };
    document.getElementById('w2-print-close').addEventListener('click',cleanup);
    document.getElementById('w2-print-now').addEventListener('click',()=>window.print());
    window.addEventListener('afterprint',cleanup,{once:true});
    setNotice('Rapor önizlemesi açıldı. PDF almak için “Yazdır / PDF kaydet” düğmesine dokunun.','success');
  };
  const printGroupReport = () => {
    if (!state.group?.html_snapshot) { setNotice('Önce grup raporunu oluşturun.','error'); return; }
    printHtml('Haftalık Grup Raporu',state.group.html_snapshot);
  };
  const refresh = async () => {
    if (!supabaseClient || currentProfile?.role !== 'teacher' || !document.getElementById('weekly-report-v2-root')) return;
    await load();
  };
  injectStyles(); mount();
  const originalRender = window.render;
  if (typeof originalRender === 'function') {
    window.render = async function () {
      const result = await originalRender.apply(this, arguments);
      try { await refresh(); } catch (error) { console.error('Haftalık rapor yenileme hatası:',error); setNotice('Haftalık rapor verileri yüklenemedi: '+error.message,'error'); }
      return result;
    };
  }
  window.WeeklyReportingV2 = { refresh, generateReports, saveEvaluations, approveReports, periodForNow };
  document.addEventListener('DOMContentLoaded', () => refresh().catch(error=>setNotice(error.message,'error')));
  setTimeout(() => refresh().catch(error=>setNotice(error.message,'error')), 0);
})();