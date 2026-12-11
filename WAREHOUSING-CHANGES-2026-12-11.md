# Warehousing 변경 기록 — 2026-12-11

## 대상

- 운영 사이트: <https://warehousing.afstransco.com>
- 애플리케이션 경로: `warehousing/`
- 기능 변경 커밋: `36a0fed` — `Improve purchase capture and admin card management`
- 기록 작성 시점 기준 상태: 기능 커밋은 `main`에 푸시되었으며, Vercel 운영 배포가 `READY`로 완료됨.

## 반영한 내용

### 구매 히스토리

- 구매 제목 아래에 보조 설명처럼 표시되던 `PUR-...` 구매 번호를 제거.
- 아이템명이 있는 기록은 구매 제목과 아이템명을 보여주고, 제목이 없는 기록은 구매 번호를 제목으로 사용.

### 주문 복사·이미지 OCR

- Amazon 주문 스크린샷 전체 OCR에서 배송 배너가 누락되는 경우를 보완하기 위해, 주문 상세 이미지의 배송 문구 영역을 고해상도로 추가 인식.
- `Delivered 8 December` 같은 일-월 순서 날짜도 인식하고 주문일의 연도를 사용해 예상 배송일로 저장.
- Amazon 품목별 가격은 해당 판매자 섹션 안에서 읽도록 조정.
- OCR에서 수량이 빠졌지만 주문 소계와 품목 가격으로 수량을 하나로 결정할 수 있으면 수량을 추론하고, `Line Total`을 수량 × 단가로 채움.

### 카드 및 결제수단

- Admin 설정에 Purchase Cards 관리 영역 추가.
- 카드 회사(AFS/TNT/ZFS), 표시 이름, 끝 4자리, 연결 창고명을 등록·수정·삭제 가능.
- 카드 전체 번호는 저장하지 않고, 기존 `payment_methods` 테이블을 사용.
- 주문에서 카드 끝 4자리가 인식되면 같은 회사의 등록 카드와 대조해 결제수단을 자동 선택. 연결 창고가 일치하는 카드가 있으면 우선 선택.

### 구매 기록 삭제

- 구매 기록 작성자 또는 Admin에게 상세 화면에서 삭제 기능 제공.
- 삭제 확인 후 구매 기록과 연결된 품목을 삭제하고 첨부 파일 객체도 정리.

## 확인 사항

- `warehousing/` 프로덕션 빌드 및 TypeScript 검사가 통과함.
- 배포 후 `https://warehousing.afstransco.com/purchases` HEAD 요청이 HTTP 200을 반환함.
- 기능 커밋: `36a0fed`.
- Vercel 프로덕션 배포 ID: `dpl_CYgype3RDZozTV61bHJKtPonsSyS`.

