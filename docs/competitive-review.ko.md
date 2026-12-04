# 한국 대학생의 과제 점검 서비스 비교

2026년 12월 5일 기준. 학생이 한국어 과제 초안을 제출하기 전에 어떤 피드백을 직접 받을 수 있는지 비교했다. 개인 무료 이용 조건과 학교 계약으로 열리는 기능을 각 운영사의 공식 안내에서 확인했다.

| 서비스 | 학생이 이용할 수 있는 기능과 조건 |
|---|---|
| 카피킬러 라이트·GPT킬러 | 한국어 문장과 한글 파일을 지원한다. 라이트는 월 1회 무료이며, 직접 입력은 3,000자, 파일은 100KB까지다. 무료 이용권은 표절률과 AI작성률을 보여준다. 상세 의심 문장과 결과 확인서는 유료 이용권으로 열 수 있다. [서비스 소개](https://www.copykiller.com/) · [입력 조건](https://manual.muhayu.com/copykiller-lite_v2/check/upload) · [무료 결과의 범위](https://manual.muhayu.com/copykiller-lite_v2/check/result) |
| 카피킬러 캠퍼스 | 대학 등 기관용 서비스다. 운영사는 학술논문과 웹문서 등 100억 건의 대조 자료를 안내한다. 학생이 비교 문서를 등록해 여러 자료와 대조하는 기능도 있다. [캠퍼스 안내](https://manual.muhayu.com/copykiller-campus-v2) · [운영사가 공시한 대조 자료](https://www.copykiller.com/) · [비교 문서 등록과 대조](https://manual.muhayu.com/copykiller-campus-v2/check/compare) |
| GPTZero | 다국어 모델이 한국어를 지원한다. 무료 기본 검사는 회당 10,000자·월 10,000단어까지다. 문장 강조 고급 검사는 1회 무료 체험을 제공하며, Premium에는 고급 검사와 글쓰기 피드백이 포함된다. [한국어 지원](https://gptzero.me/news/what-is-the-best-ai-detector-for-multilingual-detection) · [요금제별 검사 범위](https://support.gptzero.me/articles/1272562776) |
| Turnitin | 학교가 계약하고 설정한 Draft Coach에서 학생이 웹·학술 자료·기제출 과제와 대조하고 인용을 점검할 수 있다. 별도 기능인 AI Writing Report는 산문 300단어 이상이 필요하며, 공식 지원 언어 목록에 한국어는 없다. [Draft Coach 이용 조건](https://guides.turnitin.com/hc/en-us/articles/28423411707533-Turnitin-Draft-Coach-FAQ) · [AI 보고서 지원 조건](https://guides.turnitin.com/hc/en-us/articles/22774058814093-Using-the-AI-Writing-Report) |
| WRITE CHECK | 학교 계약이나 회원가입 없이 HWP·HWPX·Word·텍스트 PDF 또는 붙여넣기로 최대 20,000자의 과제를 점검한다. 문장별 근거를 열어 고치고 다시 검사할 수 있다. GPT 피드백은 동의한 뒤 최대 12문장·4,800자에 제공한다. 서비스 전체 하루 20회 한도를 소진하거나 연결이 끊기면 기본 점검으로 전환한다. [과제 검사](https://write-check-campus.vercel.app/advanced/) |

## 학생이 직접 확인할 수 있는 차이

강의자료를 읽고 보고서를 쓴 학생은 과제와 자료 한 건을 붙여넣어 겹치는 구절을 나란히 읽고, 직접 인용한 부분의 따옴표와 출처 표기를 확인할 수 있다. 대조는 브라우저 안에서 처리하며 입력한 자료를 서버에 보내지 않는다. 일치 범위는 학생이 넣은 자료 한 건에 한정된다. 웹 전체의 유사 문서나 바꿔 쓴 문장까지 찾으려면 별도의 검토가 필요하다. [내 자료와 대조](https://write-check-campus.vercel.app/compare/)

AI 사용률 추정치는 모델이 AI 생성 특징으로 표시한 글자가 실제 분석 범위에서 차지하는 비율이다. 공개된 초·중·고 논설문 69편에서 ‘분석 글자의 절반 이상을 표시’한 사례는 사람 글 13편 중 0편, AI 글 56편 중 15편이었다. 대학생이 AI의 제안을 받아 일부를 고친 과제에서 작성 기여도가 얼마나 정확하게 추정되는지, 같은 자료에서 경쟁 제품보다 정확한지는 아직 검증되지 않았다. [평가 자료와 재현 방법](ai-model/README.ko.md)

## 다음 현장 검증

1. 대학생에게 직접 인용과 출처 누락이 섞인 연습 과제·강의자료를 주고 첫 방문부터 누락된 출처를 바로잡기까지 걸린 시간, 올바르게 수정한 구절 수, 휴대폰에서 중단한 단계를 기록한다.
2. 참여자가 제공에 동의한 대학 과제를 전공과 AI 활용 방식별로 모은다. 작성 기록으로 확인한 사람 작성·AI 생성·혼합 구간을 기준으로 사람 글 오탐률과 혼합 문서 추정 오차를 측정한다. 경쟁 제품에도 동일 자료를 입력하도록 허락받은 표본은 같은 조건에서 비교한다.
