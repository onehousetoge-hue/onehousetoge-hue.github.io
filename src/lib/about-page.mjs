import { reservationFooter } from "./reservation-page.mjs";
import { icon } from "./template.mjs";

const benefits = [
  ["benefit-income.svg", "빈방을 내어주고 월세를 받아요", "집주인은 익숙한 동네에 계속 살면서, 비워 둔 방의 월세를 생활비에 보탤 수 있어요."],
  ["benefit-youth.svg", "함께 살 학생은 집주인이 결정해요", "학생 소개서를 먼저 읽어보고 직접 만나보세요. 서로 뜻이 맞으면 입주를 진행해요."],
  ["benefit-chores.svg", "식사와 빨래는 각자 챙겨요", "각자의 방에서 지내고, 주방이나 세탁기를 함께 쓰는 시간과 방법을 미리 정해요."],
  ["benefit-manager.svg", "입주한 뒤에도 매니저와 상의해요", "생활하면서 불편한 점이 생기면 매니저가 두 사람의 이야기를 듣고 조율해요."],
];

export function aboutPage() {
  return `<div class="service-about">
    <section class="about-cover" aria-labelledby="about-title">
      <div class="about-wrap">
        <div class="about-edition">
          <p>한지붕 소개 <span aria-hidden="true">/</span> 언론 보도</p>
          <time datetime="2026-09-12">2026. 09. 12. 방송</time>
        </div>
        <div class="about-feature">
          <div class="about-feature-copy">
            <h1 id="about-title">MBC 뉴스데스크가<br><em>찾아간 한집살이</em></h1>
            <p>빈방을 내어준 어르신과 대학생은 어떻게 식구가 될까요? MBC ‘현장 36.5’가 두 세대의 일상을 담고, 김현수 대표에게 서로 안심하고 살 수 있는 방법을 물었습니다.</p>
          </div>
          <a class="about-broadcast" href="https://www.youtube.com/watch?v=DdCxyz9kNs4" aria-label="MBC 뉴스데스크 현장 36.5 보도 영상 보기, 유튜브">
            <img src="/assets/host/mbc-newsdesk-preview.webp" width="1280" height="720" alt="" fetchpriority="high" decoding="async">
            <span class="about-film-caption">
              <span class="about-play" aria-hidden="true"></span>
              <span><strong>MBC 보도 영상 보기</strong><small>뉴스데스크 · 현장 36.5</small></span>
              <span class="about-film-arrow" aria-hidden="true">↗</span>
            </span>
          </a>
        </div>
      </div>
    </section>

    <section class="about-scenes" aria-labelledby="about-scenes-title">
      <div class="about-wrap">
        <h2 class="about-section-label" id="about-scenes-title">보도 속 두 장면</h2>
        <div class="about-scenes-grid">
          <article>
            <p class="about-scene-source">서울시 한지붕세대공감 참여 가구</p>
            <h3>초인종이 울리면,<br>“우리 식구구나”</h3>
            <p>유수현 어르신은 10년 동안 대학생들에게 방을 내줬습니다. 취재진은 함께 살던 하늘 씨가 취업해 어르신과 작별하는 날을 담았습니다.</p>
          </article>
          <article>
            <p class="about-scene-source">김현수 대표 인터뷰</p>
            <h3>처음 만난 두 사람이<br>서로를 믿으려면</h3>
            <p>학생에게 안방을 내어주려는 집을 찾은 김현수 대표는 집주인과 학생 모두의 신원을 확인하는 일이 왜 중요한지 설명했습니다.</p>
            <a class="about-source" href="https://imnews.imbc.com/replay/2026/nwdesk/article/6851406_37004.html">MBC에서 기사 원문 읽기 <span aria-hidden="true">↗</span></a>
          </article>
        </div>
      </div>
    </section>

    <section class="about-wrap about-organization-story" aria-labelledby="about-record-title">
      <figure class="about-field">
        <img src="/assets/consultation-walk.webp" alt="공릉동 골목에서 주민과 함께 걸으며 이야기하는 상담 현장" width="640" height="853" loading="lazy" decoding="async">
        <figcaption>서울 노원구 공릉동 · 한지붕 현장 상담</figcaption>
      </figure>
      <div class="about-org-copy">
        <p class="about-section-label">한지붕이 하는 일</p>
        <h2 id="about-record-title">어르신의 빈방과<br>대학생을 연결합니다.</h2>
        <p>한지붕은 서울 노원구 공릉동에서 시작한 비영리단체입니다. 집주인이 살던 집에 머물고 대학생은 학교 가까이에서 자기 방을 구할 수 있도록, 매니저가 방 준비부터 입주 후 생활까지 함께합니다.</p>
        <div class="about-facts">
          <div class="about-metric"><p>한지붕이 관리하는 가구</p>
            <p class="about-metric-value"><strong>55</strong>가구</p>
            <small><time datetime="2026-09">2026년 9월</time> 기준</small>
          </div>
          <dl class="about-history">
            <div><dt><time datetime="2026-07-05">2026. 7. 5.</time></dt><dd>한지붕 창립총회</dd></div>
            <div><dt><time datetime="2026-07-09">2026. 7. 9.</time></dt><dd>단체 고유번호 발급</dd></div>
          </dl>
        </div>
      </div>
    </section>

    <section class="about-support" id="goals" aria-labelledby="about-support-title">
      <div class="about-wrap about-support-layout">
        <div class="about-support-copy">
          <h2 id="about-support-title">한집에서도,<br>생활은 각자의 방식으로.</h2>
          <figure class="about-space-model"><img src="/assets/about-home-640.webp" srcset="/assets/about-home-640.webp 640w, /assets/about-home-800.webp 800w" sizes="(max-width: 400px) 85vw, 340px" width="1200" height="675" alt="두 개인 방 사이에 식탁과 주방이 있는 집 모형" loading="lazy" decoding="async"><figcaption>개인 방과 공용 주방 배치 예시</figcaption></figure>
        </div>
        <div>
          <ul class="about-benefits">${benefits.map(([file, title, detail]) => `
            <li><img src="/assets/figma/${file}" width="44" height="44" alt="" loading="lazy" decoding="async"><div><h3>${title}</h3><p>${detail}</p></div></li>`).join("")}
          </ul>
          <div class="about-guide-links"><a href="/how-it-works/">학생 소개부터 입주까지 ${icon("arrow")}</a><a href="/#rent-faq">집주인이 자주 묻는 질문 ${icon("arrow")}</a></div>
        </div>
      </div>
    </section>
    <section class="about-wrap about-next" aria-labelledby="about-next-title">
      <div><h2 id="about-next-title">우리 동네도 방문할 수 있나요?</h2>
        <p>동네 이름을 남겨주시면 매니저가 방문 가능 여부를 확인해 드립니다.</p></div>
      <a class="about-contact" href="/consultation/">상담 신청하기 ${icon("arrow")}</a>
    </section>
    ${reservationFooter()}
  </div>`;
}
