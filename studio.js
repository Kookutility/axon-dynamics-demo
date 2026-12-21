'use strict';
const $ = selector => document.querySelector(selector);
const all = selector => [...document.querySelectorAll(selector)];
const titles = {
  dance: '리듬 댄스', box: '복싱 원투', shuffle: '강남스타일',
  fit: '스쿼트', groove: 'LAFAN1 댄스 102', wave: '프리스타일 댄스'
};
const film = $('#film');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const clock = sec => '0:' + String(Math.floor(sec)).padStart(2,'0') + '.' + Math.floor(sec*10+1e-6)%10;
const kind = id => ['fit','box'].includes(id) ? 'sport' : 'dance';
let selected, record, dragging = false;
let filter = 'all', expanded = false;
function pressed(buttons, current) {
  all(buttons).forEach(b => b.setAttribute('aria-pressed', String(b === current)));
}
function renderList() {
  const ids = Object.keys(titles).filter(id => filter === 'all' || kind(id) === filter);
  $('#clips').replaceChildren(...ids.slice(0, expanded ? ids.length : 3).map(id => {
    const b = document.createElement('button');
    b.className = 'clip';
    b.setAttribute('aria-pressed', String(id === selected));
    b.setAttribute('aria-label', titles[id] + ' 재생');
    b.innerHTML = `<span class="strip"><img src="media/motions/${id}-strip.webp" width="900" height="440" alt="">
      <svg><use href="#play"/></svg><time>${runs[id].durationSec.toFixed(2)}초</time></span>
      <strong>${titles[id]}</strong><span class="model">${runs[id].model}</span>`;
    b.onclick = () => { choose(id, true); showPlayer(); };
    return b;
  }));
  $('#more').hidden = ids.length <= 3;
  $('#more').textContent = expanded ? '접기 −' : '예시 더 보기 ＋';
  $('#more').setAttribute('aria-expanded', String(expanded));
}
all('[data-kind]').forEach(b => b.onclick = () => {
  filter = b.dataset.kind;
  pressed('[data-kind]', b);
  expanded = false;
  renderList();
});
$('#more').onclick = () => {
  expanded = !expanded;
  renderList();
  (expanded ? all('.clip')[3] : $('#contents')).scrollIntoView({block:'nearest'});
};
const showPlayer = () => $('#player').scrollIntoView({block:'center'});
function play() {
  film.play().catch(error => {
    if (!['AbortError','NotAllowedError'].includes(error.name)) film.controls = true;
  });
}
let sourceVersion = 0, clipUrl, pendingTime = 0, playOnLoad = false;
async function loadClip(id, autoplay) {
  const version = ++sourceVersion;
  playOnLoad = autoplay;
  pendingTime = 0;
  const src = 'media/motions/' + id + '.mp4' + (id.startsWith('arena/') ? '?v=169' : '');
  film.removeAttribute('src');
  film.load();
  if (clipUrl) URL.revokeObjectURL(clipUrl);
  clipUrl = null;
  // These short clips also need frame seeking on static hosts without HTTP byte ranges.
  if (location.protocol !== 'file:') {
    try {
      const response = await fetch(src);
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const blob = await response.blob();
      if (version !== sourceVersion) return;
      clipUrl = URL.createObjectURL(blob);
    } catch (error) {
      console.warn('동영상 파일을 직접 재생합니다.',error);
    }
  }
  if (version !== sourceVersion) return;
  film.onloadedmetadata = () => {
    if (version !== sourceVersion) return;
    film.playbackRate = Number($('#rate').value);
    film.currentTime = pendingTime;
    if (playOnLoad) play();
  };
  film.src = clipUrl || src;
}
function seekTo(time) {
  pendingTime = time;
  if (film.readyState >= 1) film.currentTime = time;
}
const arenas = {
  dance: { label: '휴머노이드 리듬 댄스 병렬 학습 데모', context: '휴머노이드 · 동작 연습', duration: 5.92 },
  go1: { label: 'Go1 물구나무서기 병렬 학습 중계 다시보기', context: 'Go1 · 1,024개 환경 병렬 학습', duration: 4.56 }
};
function showExample(parallel, autoplay) {
  const id = parallel ? $('#arena-motion').value : selected;
  const arena = parallel ? arenas[id] : null;
  const path = parallel ? 'arena/' + id : id;
  const duration = parallel ? arena.duration : record.durationSec;
  film.pause();
  film.controls = false;
  pressed('.views button', parallel ? $('#arena-view') : $('#results-view'));
  $('#arena-motion').hidden = $('#arena-info').hidden = !parallel;
  $('#motion').hidden = $('.labels').hidden = $('.split').hidden = parallel;
  if (parallel) {
    $('#arena-info span').textContent = id === 'go1' ? '중계 다시보기' : '병렬 학습 데모';
    $('#arena-context').textContent = arena.context;
  }
  film.setAttribute('aria-label', parallel ? arena.label : titles[id] + ' 목표 자세와 학습 결과 비교');
  film.poster = 'media/motions/' + path + (parallel ? '.jpg?v=169' : '.webp');
  $('#total').textContent = clock(duration);
  $('#seek').max = duration;
  loadClip(path, autoplay);
  updateTimeline();
}
$('#arena-motion').onchange = () => showExample(true, true);
$('#arena-view').onclick = () => { if ($('#arena-motion').hidden) showExample(true, true); };
$('#results-view').onclick = () => { if ($('#motion').hidden) showExample(false, true); };
function choose(id, autoplay, parallel = false) {
  selected = id;
  record = runs[id];
  $('#motion').value = $('#analysis-motion').value = id;
  setReview(id);
  showExample(parallel, autoplay);
  renderList();
}
for (const select of [$('#motion'), $('#analysis-motion')]) {
  for (const [id,title] of Object.entries(titles)) select.add(new Option(title,id));
  select.onchange = () => choose(select.value, select.id === 'motion');
}
function updateTimeline() {
  $('#elapsed').textContent = clock(film.currentTime);
  if (!dragging) $('#seek').value = film.currentTime;
  $('#seek').style.setProperty('--at', (film.currentTime / Number($('#seek').max) * 100)+'%');
}
function playState() {
  $('#toggle').setAttribute('aria-label',film.paused?'재생':'일시 정지');
  $('#toggle use').setAttribute('href',film.paused?'#play':'#pause');
}
film.onpause = film.onplay = playState;
film.onclick = $('#toggle').onclick = () => {
  if (!film.readyState) { playOnLoad = true; return; }
  film.paused ? play() : film.pause();
};
$('#seek').onpointerdown = () => { dragging = true; };
window.addEventListener('pointerup', () => { dragging = false; });
window.addEventListener('pointercancel', () => { dragging = false; });
$('#seek').oninput = e => {
  seekTo(Number(e.target.value));
};
$('#rate').onchange = e => { film.playbackRate = Number(e.target.value); };
$('#fullscreen').onclick = async () => {
  if (document.fullscreenElement) await document.exitFullscreen();
  else if ($('#player').requestFullscreen) await $('#player').requestFullscreen();
  else film.webkitEnterFullscreen?.();
};
film.ontimeupdate = updateTimeline;

// Each clip pairs the target pose with the same instant in the simulation.
// The two marker positions are projected from the 3D joint at 50 fps.
const reviewText = {
  dance: ['왼발이 목표보다 낮아요', '왼발 끝이 바닥에 닿을 듯해요. 왼발을 들어 올리는 구간만 골라 조금 더 높이 들도록 연습시켜 보세요.'],
  box: ['왼손이 살짝 낮아요', '주먹을 얼굴 앞으로 가져올 때 왼쪽 손목이 목표보다 살짝 아래에 있어요. 두 주먹이 눈높이에 오는 순간을 비교해 보세요.'],
  shuffle: ['왼손이 허리 아래로 내려갔어요', '목표 자세는 두 손이 허리 옆에 있어요. 로봇은 무릎을 깊이 굽히면서 왼손이 허벅지까지 내려갔어요.'],
  fit: ['목표보다 덜 앉았어요', '팔을 앞으로 뻗고 앉을 때 엉덩이와 오른쪽 팔꿈치가 함께 높아져요. 가장 깊이 앉는 구간을 다시 연습시켜 보세요.'],
  groove: ['왼발이 바닥에 더 가까워요', '오른발에 체중을 싣는 순간을 보세요. 왼발을 조금 더 높이 들면 목표 자세에 가까워져요.'],
  wave: ['오른쪽 무릎이 더 높아요', '다리를 벌리고 몸을 낮출 때 뒷다리를 보세요. 로봇은 오른쪽 무릎을 목표만큼 내리지 않았어요.']
};
const reviewVideo = $('#pose-video');
const markers = all('.marker');
const slow = $('#slow');
let trackingFrame;
function markPose(index) {
  const frames = poses[selected].markers;
  const points = frames[Math.min(index, frames.length - 1)];
  markers.forEach((marker, i) => {
    marker.style.left = points[i*2] + '%';
    marker.style.top = points[i*2+1] + '%';
  });
}
function trackPose() {
  markPose(Math.floor(reviewVideo.currentTime * 50));
  if (!reviewVideo.paused) trackingFrame = requestAnimationFrame(trackPose);
}
function slowLabel(text, icon) {
  $('#slow span').textContent = text;
  $('#slow use').setAttribute('href','#' + icon);
}
function resetPose() {
  cancelAnimationFrame(trackingFrame);
  reviewVideo.pause();
  reviewVideo.classList.remove('show');
  reviewVideo.removeAttribute('src');
  reviewVideo.load();
  $('#reset-pose').hidden = true;
  slowLabel('천천히 보기','play');
  markPose(poses[selected].peak);
}
function setReview(id) {
  const [finding, advice] = reviewText[id];
  $('#pose-still').src = 'media/motions/compare/' + id + '.webp';
  $('#pose-still').alt = titles[id] + '의 목표 자세와 학습 결과 비교';
  $('#run-label').textContent = titles[id] + ' · ' + poses[id].time.toFixed(2) + '초 지점';
  $('#finding').textContent = finding;
  $('#advice').textContent = advice;
  cancelOpening();
  switchEditor(false);
  $('#review-error').hidden = true;
  resetPose();
}
// The public demo edits only an in-memory copy of the motion sequence.
const editButton = $('#edit-pose');
const editor = $('#pose-editor');
let activeRig, editVersion = 0;

function switchEditor(open) {
  if (!open) {
    activeRig?.dispose();
    activeRig = null;
  }
  editor.hidden = $('#rig-stage').hidden = !open;
  $('#pose-report').hidden = $('.comparison').hidden = $('#save').hidden = open;
  $('#run-note').textContent = open ? '빈 곳을 끌면 시점이 바뀝니다. 데모를 닫으면 수정한 내용은 사라져요.' :
    record.model + ' 시뮬레이션 예시 · ' + (record.fell ? '동작 중에 넘어졌어요.' : '끝까지 넘어지지 않았어요.');
}
function cancelOpening() {
  editVersion++;
  editButton.removeAttribute('aria-busy');
  editButton.disabled = false;
}
editButton.onclick = async () => {
  const version = ++editVersion;
  $('#review-error').hidden = true;
  editButton.disabled = true;
  editButton.setAttribute('aria-busy','true');
  try {
    const { loadRig } = await import('./pose-editor.js?v=timeline2');
    if (version !== editVersion) return;
    const mount = await loadRig(selected);
    if (version !== editVersion) return;
    resetPose();
    switchEditor(true);
    activeRig = mount(poses[selected].joint);
    $('#rig-space').focus({preventScroll:true});
    const box = $('.analysis').getBoundingClientRect();
    if (box.top < 76 || box.bottom > innerHeight) $('.analysis').scrollIntoView({block:'center'});
  } catch (error) {
    if (version !== editVersion) return;
    console.error(error);
    switchEditor(false);
    $('#review-error').textContent = '3D 모델을 열 수 없어요. WebGL을 지원하는 브라우저에서 다시 시도해 주세요.';
    $('#review-error').hidden = false;
  } finally {
    if (version === editVersion) cancelOpening();
  }
};
$('#exit-edit').onclick = () => {
  switchEditor(false);
  editButton.focus({preventScroll:true});
};
$('#verify').addEventListener('keydown', e => {
  if (e.key === 'Escape' && !editor.hidden) $('#exit-edit').click();
});
slow.onclick = async () => {
  cancelOpening();
  $('#review-error').textContent = '영상을 불러오지 못했어요. 다시 눌러 주세요.';
  if (!reviewVideo.paused) {
    reviewVideo.pause();
    slowLabel('이어서 보기','play');
    return;
  }
  $('#review-error').hidden = true;
  if (!reviewVideo.hasAttribute('src')) reviewVideo.src = 'media/motions/compare/' + selected + '.mp4';
  reviewVideo.playbackRate = 0.4;
  try {
    await reviewVideo.play();
  } catch (error) {
    if (error.name === 'AbortError') return;
    resetPose();
    $('#review-error').hidden = false;
  }
};
reviewVideo.onplaying = () => {
  reviewVideo.classList.add('show');
  $('#reset-pose').hidden = false;
  slowLabel('일시 정지','pause');
  cancelAnimationFrame(trackingFrame);
  trackPose();
};
reviewVideo.onended = $('#reset-pose').onclick = resetPose;
$('#save').onclick = () => {
  const rows = record.times.map((t,i)=>[t,record.target[i],record.actual[i],record.rms[i],record.tilt[i]].join(','));
  rows.unshift('time_s,left_shoulder_target_deg,left_shoulder_actual_deg,all_joints_rms_deg,tilt_deg');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([rows.join('\r\n')],{type:'text/csv;charset=utf-8'}));
  a.download = record.policy + '.csv';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),3000);
};
choose('dance', !reduced.matches, true);

const dialog = $('dialog');
const entry = $('#entry'), upload = $('#upload');
const start = $('#start'), finish = $('#finish');
const localPreview = ['localhost','127.0.0.1'].includes(location.hostname);
let mode = 'text', videoId = '', objectUrl = '', resume = false;
const drafts = {text:'',youtube:''};
const paths = {
  text: {
    hint:'', placeholder:'예: 오른손을 흔들어 인사해',
    first:$('#first-step').textContent, second:$('#second-step').textContent,
    action:'예시로 시작하기', copy:'설명 복사'
  },
  youtube: {
    hint:'유튜브 주소를 붙여 넣고 따라 할 구간을 선택하세요.', placeholder:'YouTube 링크 붙여넣기',
    first:'유튜브 링크를 붙여 넣고 시작과 끝을 고르세요. 한 번에 최대 5분까지 선택할 수 있어요.',
    second:'스튜디오의 ‘행동 가르치기 → 영상·유튜브’에 링크를 붙여 넣고 구간을 맞추세요. 여러 사람이 나오면 한 명을 선택해 자세를 확인하세요.',
    action:'링크 입력하기', copy:'링크 복사'
  },
  file: {
    hint:'MP4 또는 WebM · 최대 5분, 96MB. 파일은 기기에만 남아요.',
    first:'기기에서 짧은 영상을 선택하세요. 팔과 다리가 화면에 모두 보이는 구간을 고르면 자세를 확인하기 쉬워요.',
    second:'스튜디오의 ‘행동 가르치기 → 영상·유튜브’에서 원본 파일을 선택하세요. 추출한 동작을 3D로 미리 보고 필요한 부분을 조정하세요.',
    action:'내 영상 선택하기', copy:'설정 복사'
  }
};
if (!localPreview) $('.launch').firstChild.textContent = '스튜디오 이용 안내 ';
function setMode(button) {
  if (mode !== 'file') drafts[mode] = entry.value;
  mode = button.dataset.mode;
  const path = paths[mode];
  pressed('[data-mode]',button);
  entry.hidden = entry.disabled = mode==='file';
  upload.hidden = upload.disabled = mode!=='file';
  $('#tube').hidden = mode !== 'youtube';
  $('.suggestions').hidden = mode!=='text';
  entry.value = drafts[mode] || '';
  entry.maxLength = mode==='text'?240:500;
  entry.placeholder = path.placeholder || '';
  entry.setAttribute('aria-label',button.textContent);
  $('#prepare span').textContent = mode==='text'?'다음':'구간 선택';
  $('#hint').textContent = path.hint;
  $('#first-step').textContent = path.first;
  $('#second-step').textContent = path.second;
  $('#try-example').firstChild.textContent = path.action + ' ';
  if (!entry.hidden) entry.focus({preventScroll:true});
}
all('[data-mode]').forEach(button=>button.onclick=()=>setMode(button));
all('[data-prompt]').forEach(button=>button.onclick=()=>{
  entry.value = button.dataset.prompt;
  $('#hint').textContent = '';
  entry.focus({preventScroll:true});
});
$('#try-example').onclick=()=>{
  $('#learn').scrollIntoView();
  if (mode==='file') upload.click();
  else if (mode==='text' && !entry.value.trim()) $('[data-prompt]').click();
  else entry.focus({preventScroll:true});
};
function showExamples(){
  if(location.hash==='#contents') $('#contents').open = true;
}
showExamples();
window.addEventListener('hashchange',showExamples);
function openDialog(title,message,editing=false){
  resume=!film.paused || (!film.readyState && playOnLoad);
  playOnLoad=false;
  film.pause();
  $('#dialog-title').textContent=title;
  $('#message').textContent=message;
  $('#settings').hidden=!editing;
  $('#trim').hidden=mode==='text';
  $('#advanced').hidden=mode==='text';
  $('#advanced').open=false;
  $('#copy').hidden=!editing;
  $('#request').readOnly=mode!=='text';
  $('#request').maxLength=mode==='text'?240:1000;
  $('#request').setAttribute('aria-label',mode==='text'?'가르칠 동작 설명':'선택한 학습 설정');
  $('#preview').hidden=!editing || mode==='text';
  $('#local').href='http://127.0.0.1:8792/';
  $('#local').hidden=!localPreview || editing;
  dialog.showModal();
}
$('#close').onclick=()=>dialog.close();
dialog.onclose=()=>{
  $('#preview').replaceChildren();
  if (!$('#settings').hidden && mode==='text') entry.value=$('#request').value;
  if(objectUrl)URL.revokeObjectURL(objectUrl);
  objectUrl='';
  if(resume){ playOnLoad=true; if(film.readyState)play(); }
};
$('.launch').onclick=()=>openDialog('Humanoid Studio',
  localPreview?'이 PC에서 실행 중인 8792 스튜디오를 열어 로봇을 선택하세요. 3D 실험실의 행동 가르치기에서 동작을 만들 수 있습니다.':
  '동작 학습은 별도 스튜디오에서 실행됩니다. 이 페이지에서 예제와 검증 기록을 체험하거나 이메일로 스튜디오 이용을 문의하세요.');
const worlds={
  boxing:['로봇 복싱','G1이나 AI Sapiens의 내 스킬에서 복싱 동작을 장착하세요. 멀티플레이 → 복싱장을 열고 샌드백 연습, 봇 대전, 친구 초대 중 하나를 선택하세요.'],
  factory:['공장 실험실','3D 실험실에서 멀티플레이 → 공장을 열고 검증을 마친 보행 버전을 선택하세요. 친구 초대를 눌러 생성한 초대 링크를 친구에게 전달하면 같은 공간에서 만날 수 있습니다.']
};
all('[data-world]').forEach(b=>b.onclick=()=>openDialog(...worlds[b.dataset.world]));
function youtubeId(input) {
  try {
    const url=new URL(input);
    if(!['https:','http:'].includes(url.protocol))return '';
    const host=url.hostname.replace(/^(www\.|m\.)/,'');
    const [,type,pathId]=url.pathname.split('/');
    const id=host==='youtu.be'?type:host==='youtube.com'?
      (type==='watch'?url.searchParams.get('v'):['shorts','embed','live'].includes(type)?pathId:''):'';
    return /^[\w-]{11}$/.test(id||'')?id:'';
  } catch { return ''; }
}
function copyLabel() {
  return paths[mode].copy + (localPreview?' 후 스튜디오 열기 ↗':'');
}
function updateRequest(){
  const a=Number(start.value), b=Number(finish.value);
  const url=videoId?'https://www.youtube.com/watch?v='+videoId:'';
  const material=mode==='text'?entry.value.trim():(url||upload.files[0]?.name||'')+' '+a+'초부터 '+b+'초까지';
  $('#request').value=mode==='text'?material:material+' · '+$('#part').value+' · '+$('#speed').value;
  const localFilm=$('#preview video');
  const invalid=mode!=='text' && (!(b>a) || b-a>300 || (localFilm && b>localFilm.duration+.001));
  finish.setCustomValidity(invalid?'영상 길이 안에서 시작보다 늦은 종료 시점을 선택하세요. 최대 구간은 300초입니다.':'');
  $('#copy').textContent=copyLabel();
}
function previewRange(){
  updateRequest();
  if(!$('#settings').reportValidity())return;
  if(mode==='youtube'){
    const iframe=document.createElement('iframe');
    iframe.allow='autoplay; encrypted-media; fullscreen';
    iframe.title='유튜브 선택 구간 미리보기';
    iframe.referrerPolicy='strict-origin-when-cross-origin';
    iframe.src='https://www.youtube-nocookie.com/embed/'+videoId+'?start='+Math.floor(+start.value)+'&end='+Math.ceil(+finish.value)+'&autoplay=1';
    $('#preview').replaceChildren(iframe);
  } else {
    const video=$('#preview video');
    video.currentTime=Number(start.value);
    video.play().catch(()=>$('#message').textContent='이 브라우저에서 재생할 수 없는 동영상입니다.');
  }
}
$('#source').onsubmit=e=>{
  e.preventDefault();
  videoId='';
  const file=upload.files[0];
  if(mode==='text' && !entry.value.trim()){
    $('#hint').textContent='가르칠 동작을 입력하거나 위의 예시를 선택하세요.';
    entry.focus();return;
  }
  if(mode==='youtube' && !(videoId=youtubeId(entry.value.trim()))){
    $('#hint').textContent='유튜브 영상 주소를 확인하세요. 일반 링크, Shorts, youtu.be를 지원합니다.';
    entry.focus();return;
  }
  if(mode==='file' && (!file || !['video/mp4','video/webm'].includes(file.type)||file.size>96*1024*1024)){
    $('#hint').textContent='96MB 이하의 MP4 또는 WebM 파일을 선택하세요.';return;
  }
  $('#hint').textContent=paths[mode].hint;
  start.value=0;finish.value=10;
  const help=mode==='text'?
    '스튜디오에서 로봇을 선택하세요. ‘행동 가르치기 → AI 동작 생성’에 이 문장을 붙여 넣고 ‘3D 미리보기 만들기’를 누르면 돼요.':
    '스튜디오의 ‘행동 가르치기 → 영상·유튜브’에서 '+(videoId?'복사한 링크를 붙여 넣고':'같은 파일을 다시 선택하고')+' 위의 구간을 지정하세요. 실제 학습은 스튜디오에서 시작해요.';
  openDialog(mode==='text'?'이 동작을 가르칠까요?':'어느 구간을 가르칠까요?',help,true);
  if(mode==='file'){
    const v=document.createElement('video');
    v.controls=true;v.playsInline=true;
    v.onloadedmetadata=()=>{
      if(v.duration>300 || !Number.isFinite(v.duration)){
        $('#message').textContent='재생 시간이 5분 이하인 영상을 선택하세요.';
        $('#settings').hidden=$('#copy').hidden=true;return;
      }
      finish.value=Math.floor(Math.min(10,v.duration)*10)/10;
      updateRequest();
    };
    v.onerror=()=>{ $('#message').textContent='파일을 열 수 없습니다. 다른 영상을 선택하세요.';$('#settings').hidden=$('#copy').hidden=true; };
    v.ontimeupdate=()=>{if(v.currentTime>=+finish.value)v.pause();};
    objectUrl=URL.createObjectURL(file);
    v.src=objectUrl;
    $('#preview').replaceChildren(v);
  }
  updateRequest();
  if(mode==='youtube')previewRange();
};
$('#settings').oninput=e=>{
  if(e.target===$('#request')) $('#copy').textContent=copyLabel();
  else updateRequest();
};
$('#play-range').onclick=previewRange;
$('#settings').onsubmit=async e=>{
  e.preventDefault();
  const value = mode==='youtube'?'https://www.youtube.com/watch?v='+videoId:$('#request').value.trim();
  if (!value) {
    $('#message').textContent='가르칠 동작을 한 문장으로 적어 주세요.';
    $('#request').focus();return;
  }
  if (mode==='text') entry.value=value;
  try {
    await navigator.clipboard.writeText(value);
    $('#copy').textContent='복사 완료 ✓';
    if(localPreview) window.open($('#local').href,'_blank','noopener,noreferrer');
  } catch {
    const field=$('#request');
    field.focus();
    field.setSelectionRange(0,value.length);
    $('#message').textContent='자동 복사가 허용되지 않았어요. 선택된 내용을 직접 복사해 주세요.';
  }
  $('#local').hidden=!localPreview;
};
function menu(open){
  $('#nav').classList.toggle('open',open);
  $('#menu').setAttribute('aria-expanded',String(open));
  $('#menu').setAttribute('aria-label',open?'메뉴 닫기':'메뉴 열기');
}
$('#menu').onclick=()=>menu(!$('#nav').classList.contains('open'));
document.addEventListener('click',e=>{if(!$('#menu').contains(e.target))menu(false);});
document.addEventListener('keydown',e=>{if(e.key==='Escape')menu(false);});
if (['#lab','#pallet-lab','#vehicle-lab','#services','#deployment','#about'].includes(location.hash)) location.replace('lab.html'+location.hash);
if (['#training','#models','#studio'].includes(location.hash)) location.replace('#learn');
