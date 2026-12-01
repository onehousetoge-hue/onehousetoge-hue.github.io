import { reservationFooter } from "./reservation-page.mjs";
import { icon } from "./template.mjs";

export function hostGuidePage() {
  return `<div class="host-guide">
    <section class="guide-cover" aria-labelledby="guide-title">
      <div class="guide-wrap guide-cover-inner">
        <div class="guide-intro">
          <p class="guide-kicker">집주인을 위한 입주 안내</p>
          <h1 id="guide-title">우리 집에 함께 살 학생,<br><em>집주인이 직접 결정해요.</em></h1>
          <p class="guide-lead">방을 등록하면 한지붕이 학생의 소개서를 보내드려요. 천천히 읽어보고, 만나고 싶은 학생을 골라보세요.</p>
          <div class="guide-actions">
            <a class="guide-primary" href="#student-letter">학생 소개서 미리 보기 ${icon("arrow", "guide-down")}</a>
            <a class="guide-link" href="/rooms/register/">방 등록하기 ${icon("arrow")}</a>
          </div>
        </div>
        <img class="guide-portrait" src="/assets/host/reading-student-letter.webp" alt="햇살이 드는 집에서 학생 소개서를 읽는 집주인" width="1200" height="800" fetchpriority="high">
      </div>
    </section>

    <section class="guide-wrap guide-letter-section" id="student-letter" aria-labelledby="guide-letter-title" tabindex="-1">
      <div class="guide-section-copy">
        <h2 id="guide-letter-title">“저녁에는 보통<br>몇 시에 들어오나요?”</h2>
        <p>함께 살면 궁금해질 것들, 소개서에서 먼저 살펴보세요. 우리 집 생활과 잘 맞을지 그려볼 수 있어요.</p>
      </div>
      <div class="guide-letter-mat">
        <article class="guide-letter" aria-labelledby="guide-letter-heading">
          <header class="guide-letter-head">
            <h3 id="guide-letter-heading">${icon("mail")} 학생 소개서</h3>
            <span>예시</span>
          </header>
          <p class="guide-salutation">집주인께,</p>
          <p class="guide-letter-text">안녕하세요. 이번 학기에는 학교 가까이에서 지내고 싶어요. 수업이 끝나면 도서관에 들렀다가 저녁 7시쯤 집에 와요.</p>
          <dl class="guide-letter-facts">
            <div><dt>희망 거주 기간</dt><dd>3월부터 6월까지, 한 학기</dd></div>
            <div><dt>집에서 보내는 시간</dt><dd>저녁에는 조용히 책 읽는 걸 좋아해요.</dd></div>
          </dl>
        </article>
      </div>
    </section>

    <section class="guide-meeting" aria-labelledby="guide-meeting-title">
      <div class="guide-wrap guide-meeting-inner">
        <div class="guide-meeting-copy">
          <h2 id="guide-meeting-title">소개서가 마음에 들면,<br>직접 만나 이야기해요.</h2>
          <p>욕실을 쓰는 시간, 주방을 함께 쓰는 방법처럼 소개서만으로 알기 어려운 건 만나서 물어보세요.</p>
          <dl class="guide-choices">
            <div><dt>함께 살고 싶어요</dt><dd>집주인과 학생 두 분의 뜻이 맞으면 생활 약속과 입주 날짜를 정하고 계약해요.</dd></div>
            <div><dt>다른 학생을 만나볼래요</dt><dd>생활 방식이 맞지 않으면 매니저에게 말씀해 주세요. 다른 학생의 소개서를 요청할 수 있어요.</dd></div>
          </dl>
        </div>
        <img class="guide-meeting-photo" src="/assets/host/hero-companion.webp" alt="식탁에 마주 앉아 차를 마시며 이야기하는 두 사람" width="1000" height="750" loading="lazy" decoding="async">
      </div>
    </section>

    <section class="guide-start" aria-labelledby="guide-start-title">
      <div class="guide-wrap guide-start-inner">
        <h2 id="guide-start-title">학생을 소개받고 싶다면,<br>우리 집 빈방부터 등록해 보세요.</h2>
        <div class="guide-actions">
          <a class="guide-primary" href="/rooms/register/">방 등록하기 ${icon("arrow")}</a>
          <a class="guide-link" href="/reservation/">우리 집 예상 월세 알아보기 ${icon("arrow")}</a>
        </div>
      </div>
    </section>
    ${reservationFooter()}
  </div>`;
}
