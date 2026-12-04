# WRITE CHECK

대학생이 과제를 제출하기 전에 쓰는 무료 한국어 문장 점검 웹앱입니다. 학생은 가입하거나 API 키를 입력할 필요가 없습니다.

[서비스 소개](https://write-check-campus.vercel.app/) · [GPT 고급 분석](https://write-check-campus.vercel.app/advanced/) · [기본 점검](https://write-check-campus.vercel.app/basic/) · [관리자 대시보드](https://write-check-campus.vercel.app/admin/) · [출시 평가와 개선 계획](docs/release-review.ko.md)

## 과제 점검

1. 본문을 붙여 넣거나 워드(DOCX, Word 97–2003 DOC), 한글(HWP 5, HWPX), 텍스트가 있는 PDF를 선택합니다. 파일 하나당 4 MB까지 받습니다.
2. 파일은 **본문 추출하기**를 누른 후 서버로 전송됩니다. 미리보기에서 문단과 표의 순서를 확인하고 **본문에 적용**을 누릅니다. 스캔 PDF에는 OCR이 필요하며 암호나 복사 제한이 있는 문서는 지원하지 않습니다.
3. 공백 포함 20,000자까지 점검할 수 있습니다. 인용문·참고문헌·표지·목차의 제외 여부를 정하고 GPT 분석에 동의해 실행하면 문장별 근거와 수정 제안을 확인합니다. 기본 점검을 선택하면 WRITE CHECK 서버에서 반복 표현, 출처 표시, 문장 길이 등을 점검합니다. 결과에서 문단별 자동 제외를 되돌릴 수 있습니다.
4. 글을 고쳐 다시 점검하면 직전 결과와 비교합니다. **인쇄 · PDF 저장**으로 결과를 보관할 수 있습니다.

결과 첫머리의 **AI 사용률 추정**은 한국어 문단 분류 모델이 AI 생성 특징으로 표시한 글자 수를 실제 분석한 글자 수로 나눠 보여줍니다. 계산에는 공백을 제외합니다. 함께 표시되는 분자·분모, 분석 구간 수와 미분석 분량을 확인하세요. 글만으로 실제 AI 사용 내역이나 표절 여부를 확인할 수 없습니다. [산정 방식과 검증 결과](docs/ai-model/README.ko.md)

## GPT 고급 점검

소개 화면에서 **과제 검사 시작**을 누르면 GPT 고급 분석이 열립니다. 설치한 앱은 검사 화면으로 바로 연결됩니다. 전송 대상을 확인한 뒤 한 번의 동의로 분석을 실행합니다. 한 번에 검사 대상 앞 12문장, 문장당 최대 600자, 총 4,800자이며 자동 제외한 구간은 전송 대상에서 빠집니다. 모델이 인용한 근거를 해당 문장의 실제 구절과 대조한 뒤 표시합니다. GPT 연결 실패, 시간 초과, 무료 한도 소진 시 같은 글과 검사 설정으로 기본 점검을 마치고 전환 이유를 표시합니다. 두 모드 모두 AI 사용률 추정에 같은 한국어 분류기를 사용합니다.

## 원문과 사용량

파일 추출 및 규칙 점검은 서울 리전의 Vercel Functions에서 처리합니다. 분야·검사 목적·문서 유형·입력 방식·모드·문장별 신호 수를 집계합니다. 통계에는 원문, 파일명, 학번, 사용자 ID, IP가 들어가지 않습니다. 서비스 개선에 별도로 동의한 검사는 전체 원문과 결과를 30일간 보관하고 운영자가 열람할 수 있습니다. 삭제 코드로 먼저 지울 수 있습니다. 파일 자체는 보관하지 않습니다. 편집 중인 텍스트는 탭 메모리에 두며 새로고침하면 지워집니다. 인쇄나 내려받기로 저장한 파일은 기기에 남습니다.

심화 설명에 동의하면 서버가 문장 구간, 문장 ID와 문서 유형을 OpenAI Responses API에 보냅니다. 응답 저장 옵션은 비활성화합니다. 제공자의 보관 정책은 [OpenAI API 데이터 처리 안내](https://developers.openai.com/api/docs/guides/your-data)를 참고하세요.

Vercel Production에는 서버 전용 비밀 변수 `OPENAI_API_KEY`와 비공개 Vercel Blob 스토어를 연결합니다. 스토어에는 한국 시간 기준 날짜별 요청 횟수만 기록합니다. 하루 20회는 서비스 전체가 공유하며 외부 호출 직전에 차감됩니다. 저장소 오류나 한도 소진 시 기본 점검은 계속 사용할 수 있습니다. `WRITE_CHECK_ACCESS_CODE`를 지정하면 심화 요청에 운영자 지정 접근 코드를 요구합니다.

## 홈 화면과 관리자

학생 화면 하단에서 **앱 설치**를 선택합니다. 브라우저 설치 창 또는 기기별 홈 화면 추가 방법이 열립니다. 서버 연결이 있어야 검사를 실행할 수 있습니다.

관리자는 `/admin/`에서 서비스 전용 아이디와 비밀번호로 접속합니다. 한국 시간 기준 최근 7·30·90일 검사 건수, 분야·자가 응답 목적·입력 경로·모드·점검 신호, 보관에 동의한 최근 결과를 확인할 수 있습니다. GPT 요청 결과는 완료·기본 점검 요청·전환 사유별로 집계합니다. 원인 집계 전의 기본 결과는 별도로 표시합니다. 관리자가 보관 결과를 열면 검사 ID와 열람 시각만 30일간 기록합니다. 예시문과 검사 조건 재계산은 통계에서 제외합니다. 학생 공개 계정이나 가입 절차는 없습니다.

Supabase 마이그레이션은 `supabase/migrations/`에 있습니다. 비공개 `write_check_private` 스키마에서 통계·보관 자료·관리자 세션을 관리하고 전용 서버 토큰으로 범위를 제한한 RPC를 호출합니다. 운영 환경은 `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `WRITE_CHECK_DATABASE_TOKEN`, `WRITE_CHECK_COLLECTION_ENABLED`, `WRITE_CHECK_ADMIN_PASSWORD_HASH`, `WRITE_CHECK_ADMIN_SESSION_SECRET`을 사용합니다. 비밀값과 학생 원문은 저장소에 넣지 않습니다.

## 개발과 검증

Node.js 24 및 npm을 사용합니다. 프로덕션 빌드는 고정된 모델 릴리스의 체크섬을 검증해 서버 추론에 필요한 파일을 준비합니다. Vercel이 Next.js 앱과 서버 API를 함께 배포합니다.

```sh
ONNXRUNTIME_NODE_INSTALL=skip npm ci
npm run model:prepare
npm test
npm run build
npm run typecheck
BASE_URL=https://write-check-campus.vercel.app PLAYWRIGHT_CHANNEL=chrome npm run test:e2e
```

브라우저 테스트는 점검·문서 업로드·개인정보 동의·수정 비교·인쇄 흐름을 검증합니다. GPT의 오류 및 한도 처리는 모의 응답으로 확인해 반복 실행에 따른 모델 호출 비용을 방지합니다. 한국어 분석 규칙은 `src/lib/analysis.ts`, 문서 판독과 모델 연동은 `src/server/`, 합성 문서 표본은 `tests/fixtures/documents/`에 있습니다.
