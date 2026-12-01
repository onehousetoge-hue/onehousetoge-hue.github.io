# 한지붕 방 등록 AI 운영 안내

방 등록 화면에서 Cloudflare Worker `hanjibung-room-assistant`가 OpenAI Responses API로 집주인의 질문과 정정을 해석합니다. 요청에는 현재 문장과 질문 항목, 작성 중인 방 조건, 최근 대화 최대 네 발화, 연락처 확인 여부가 들어갑니다. 연락처 입력칸, 방문 요청의 상세주소, 사진, 도면과 유입 정보는 모델에 전달하지 않습니다. 모델 이용 한도에 도달해도 집주인은 같은 초안에서 방 정보를 직접 입력하고 등록을 마칠 수 있습니다.

## 무료 크레딧 확인과 활성화

1. OpenAI API Platform에서 운영 키가 속한 조직을 선택합니다. Billing에서 **실제로 지급된 무료 API 크레딧**의 사용 가능 잔액, 지급 기간의 시작과 만료 시각을 확인합니다. 해당 프로젝트가 아래 모델에 접근할 수 있는지도 확인합니다. 운영 기록에는 확인 시각, 지급 내역 식별자, 두 시각, 잔액, 방 등록에 배정한 금액을 남깁니다. [구독 혜택과 API 크레딧](https://developers.openai.com/api/docs/guides/chatgpt-api-credits) · [API 조직 결제](https://platform.openai.com/settings/organization/billing/overview)
2. 이 Worker가 쓸 수 있는 금액만 배정합니다. 조직의 다른 프로젝트가 같은 크레딧을 쓰면 이 Worker의 장부에는 반영되지 않습니다. 실제 배정 가능한 잔액을 구분할 수 없거나 지급 기간이 확인되지 않으면 월 한도를 `0`으로 유지합니다. 무료 크레딧 소진 후 같은 조직의 유료 잔액이 사용될 수 있으므로 결제 설정과 자동 충전 상태도 확인합니다. [API 크레딧 소진 시 처리](https://developers.openai.com/api/docs/guides/chatgpt-api-credits#when-your-free-credits-run-out)
3. Cloudflare의 **Workers & Pages → hanjibung-room-assistant → Settings → Variables and Secrets**에서 아래 다섯 값을 해당 운영 버전에 설정하고 함께 적용합니다. API 키는 **Secret**으로만 입력합니다. 나머지 네 값도 Secret으로 저장할 수 있습니다. 초기 설정을 나누어 적용하면 월 한도를 마지막에 활성화합니다. [Cloudflare 운영 비밀값 설정](https://developers.cloudflare.com/workers/configuration/secrets/)

| 이름 | 운영값 |
| --- | --- |
| `OPENAI_API_KEY` | 확인한 조직의 한지붕 프로젝트용 API 키 |
| `OPENAI_ROOM_BUDGET_MICRO_USD` | UTC 달력 월에 허용할 한도. 마이크로달러 정수. `0`은 호출 중지 |
| `OPENAI_FREE_GRANT_MICRO_USD` | 이번 지급 기간 전체에 이 Worker가 사용할 수 있는 확인된 금액. 마이크로달러 정수 |
| `OPENAI_FREE_GRANT_START` | 지급된 크레딧으로 운영을 시작할 시각, UTC ISO 형식. 이 시각부터 사용 가능 |
| `OPENAI_FREE_GRANT_END` | 지급된 크레딧으로 운영을 종료할 시각, 같은 형식. 이 시각부터 호출 중단 |

1달러는 `1000000`마이크로달러입니다. 예를 들어 **실제로 배정한 잔액이 1달러이고 월 운영 한도가 25센트라면** 각각 `1000000`과 `250000`을 입력합니다. 날짜 형식은 `YYYY-MM-DDTHH:mm:ssZ` 또는 `YYYY-MM-DDTHH:mm:ss.sssZ`입니다. 한국 시각으로 표시된 값을 입력할 때는 UTC로 변환합니다.

시작·종료 설정은 실제 지급 기간 안으로 좁힌 운영 시각일 수 있습니다. 예를 들어 지급 시각보다 늦은 잔액 확인 시각에 시작하고, 확인된 만료 시각보다 먼저 종료해도 됩니다. 운영 기록에 공급자가 표시한 지급 기간과 실제로 설정한 두 시각을 함께 남깁니다.

## 차감과 갱신

호출 전에 서버가 한 요청의 최대 예상 비용을 계산합니다. 하나의 Durable Object에서 일일 횟수, 해당 월의 예약 금액, 지급 기간의 예약 금액을 한 트랜잭션으로 차감합니다. 재시작 후에도 값이 유지됩니다. 시간 초과나 응답 오류가 발생해도 이미 실행됐을 수 있어 예약액을 반환하지 않습니다. 실제 청구와 사용량은 해당 프로젝트의 대시보드에서 확인합니다. [OpenAI 사용량](https://platform.openai.com/usage)

- 일일 120회 한도는 UTC 자정, 월 한도는 새 UTC 달의 시작에 돌아옵니다. 지급 기간의 잔여 한도는 만료까지 이어집니다. 별도로 Cloudflare의 IP 기반 제한은 60초당 10회입니다.
- 코드에 고정한 최대 예약액은 **UTC 달력 월당 5달러, 확인된 지급 건 전체에 5달러**입니다. 각 한도에는 해당 환경변수와 5달러 중 더 작은 금액을 적용합니다. 한 지급 건이 여러 달에 걸쳐도 그 지급 건 전체의 상한은 5달러입니다.
- 새 무료 지급 건을 Billing에서 확인했을 때만 금액과 시작·만료 시각을 함께 교체합니다. 새 시작은 직전 지급 기간의 종료와 같거나 뒤여야 합니다. 같은 달에 새 지급 건이 시작돼도 그달의 기존 예약액은 보존합니다.
- 같은 지급 기간에서 금액을 올리거나 날짜를 바꿔도 기존 사용액을 초기화할 수 없습니다. 원래 지급 건의 만료 시각을 연장해 입력하거나 한 지급 건을 여러 기간으로 나누면 잘못된 한도가 됩니다. 중단하려면 월 한도를 `0`으로 적용합니다. 이미 승인되어 실행 중인 요청은 완료될 수 있습니다.
- 배포 시 기존 `ROOM_BUDGET` 바인딩과 `DailyBudget` 클래스, 공유 객체 이름 `room-registration`을 유지합니다. 새 네임스페이스나 새 객체로 바꾸면 기존 사용 이력과 분리됩니다.
- 대시보드에 저장한 일반 환경변수를 유지하며 코드를 배포하려면 저장소 루트에서 `wrangler deploy --config room-assistant/wrangler.jsonc --keep-vars`를 사용합니다. [Wrangler 배포 옵션](https://developers.cloudflare.com/workers/wrangler/commands/workers/#deploy)

## 단가와 모델 변경

코드는 `gpt-5.4-nano-2026-03-17`과 표준 요금(`service_tier: default`)을 고정합니다. 2026-11-29 확인한 100만 토큰당 단가는 입력 $0.20, 출력 $1.25입니다. 요청 전체 JSON을 최대 8,192바이트로 제한하고 추가 입력 여유 2,048토큰과 출력 최대 480토큰을 계산합니다. 캐시 할인을 제외한 예약액은 요청당 최대 **2,648마이크로달러($0.002648)**입니다. 입력이 짧으면 예약액도 줄어듭니다. [모델 및 공식 단가](https://developers.openai.com/api/docs/models/gpt-5.4-nano)

이 스냅샷의 공지된 종료일은 **2027-04-01**입니다. 모델이나 요금이 바뀌면 월 한도를 `0`으로 둔 상태에서 `openai.mjs`의 스냅샷, 입출력 단가와 토큰 상한, 대응 테스트를 함께 검토한 뒤 재개합니다. [OpenAI 모델 종료 일정](https://developers.openai.com/api/docs/deprecations)

## 동작 확인과 장애 대응

저장소 루트에서 다음 테스트를 실행합니다. 외부 모델 호출 없이 한도 동시 차감, 갱신, 공급자 오류 및 응답 처리를 검증합니다.

```sh
node --test tests/room-assistant.test.mjs tests/room-openai.test.mjs tests/room-monthly-budget.test.mjs
```

운영에서 AI 이용이 중단되면 방 등록 화면의 직접 입력을 계속 사용할 수 있습니다. `POST /interpret`의 응답을 기준으로 다음을 확인합니다.

| 응답 | 확인할 내용 |
| --- | --- |
| `429 limit`, `429 daily_limit` | 각각 단기 요청 제한과 UTC 일일 횟수. 해당 제한이 해제될 때까지 직접 입력을 이용합니다. |
| `429 monthly_budget` | 이번 달의 남은 한도로 해당 요청을 예약할 수 없습니다. 같은 지급 기간이 유효하면 다음 UTC 달부터 월 한도가 다시 적용됩니다. |
| `429 free_credit_exhausted` | 지급 건의 잔여 한도가 부족하거나 OpenAI가 크레딧 소진을 응답했습니다. 공급자가 소진을 확인한 지급 건은 해당 기간에 계속 차단됩니다. Billing에서 다음 지급 건을 확인합니다. |
| `503 unavailable` | 키, 금액, 지급 시각과 유효기간, 모델 접근 권한, Durable Object 및 공급자 상태를 확인합니다. |
