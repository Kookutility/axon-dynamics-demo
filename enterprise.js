'use strict';
(() => {
  const dialog = document.querySelector('#inquiry');
  const form = dialog.querySelector('form');
  const topic = form.querySelector('#topic');
  const organization = form.querySelector('#organization');
  const brief = form.querySelector('#brief');
  const status = dialog.querySelector('#copy-status');
  const address = dialog.querySelector('.address a').href;
  const hints = {
    general: ['도입 목적과 예상 일정을 적어주세요.', '계획 중인 프로젝트나 협력 제안을 자유롭게 남겨주세요.'],
    education: ['예시) 직업계고 2개 학급, 한 반 24명, 다음 학기 실습', '동시 실습 인원, 보유 장비와 수업 기간을 알려주세요.'],
    performance: ['예시) 행사 오프닝에서 로봇 2대가 30초간 안무 시연', '공연 일정, 사용 기종과 안무 영상 준비 여부를 알려주세요.'],
    testing: ['예시) G1, ONNX 파일, 팔을 들 때 목표 자세와의 오차 확인', '서비스 준비 중입니다. 파일 첨부 없이 기종, 파일 형식과 검증할 동작만 알려주세요.']
  };
  const drafts = new Map();
  let current;
  function showTopic(value) {
    if (current) drafts.set(current, brief.value);
    current = value;
    topic.value = value;
    brief.value = drafts.get(value) || '';
    brief.placeholder = hints[value][0];
    form.querySelector('#inquiry-help').textContent = hints[value][1];
    status.textContent = '';
  }
  function message() {
    const subject = ['[AXON]', topic.selectedOptions[0].text, organization.value.trim()].filter(Boolean).join(' ');
    return { subject, body: brief.value.trim() || topic.selectedOptions[0].text + ' 관련 상담을 요청합니다.' };
  }
  for (const button of document.querySelectorAll('[data-inquiry]')) {
    button.addEventListener('click', () => {
      showTopic(button.dataset.inquiry);
      dialog.showModal();
    });
  }
  topic.onchange = () => showTopic(topic.value);
  form.oninput = () => { status.textContent = ''; };
  dialog.querySelector('#dismiss').onclick = () => dialog.close();
  form.onsubmit = event => {
    event.preventDefault();
    const {subject, body} = message();
    location.href = address + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
  };
  dialog.querySelector('#copy-inquiry').onclick = async () => {
    const {subject, body} = message();
    const text = subject + '\n\n' + body;
    try {
      await navigator.clipboard.writeText(text);
      status.textContent = '메일 제목과 본문을 복사했습니다.';
    } catch {
      status.textContent = '아래 내용을 직접 복사해 주세요.\n\n' + text;
    }
  };
})();
