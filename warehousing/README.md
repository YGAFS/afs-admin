# Warehousing 구매 업무 화면 개발 기준

2026-12-10 기준. 세 역할의 화면을 먼저 맞춘 뒤 구매 처리와 권한을 연결한다. 운영 도메인에서 AFS Warehousing 로그인 화면을 확인했다. 아래 기능 대조의 근거는 저장소 기준 커밋 `bb724b6`과 창고 앱의 마지막 변경 `de42b86`이다. 운영 배포의 커밋, 운영 DB에 적용된 정책, 실제 메일 수신은 미확인이다.

## 화면 열기

저장소 루트에서 다음 명령으로 창고 앱을 시작한다. HR 앱과 별도 패키지이며 기본 개발 포트는 3001이다.

```powershell
cd warehousing
npm run dev
```

| 화면 | 첫 화면 | 메뉴 |
| --- | --- | --- |
| [Admin](http://127.0.0.1:3001/workspace-preview?view=admin) | 배송 중인 주문, 지연 경고, 처리할 구매요청 | 대시보드 · 구매요청 내역 · 구매 기록 · 전체 구매 내역 · 회사/창고 권한 · 사용법/업데이트 |
| [W.M](http://127.0.0.1:3001/workspace-preview?view=wm) | 내 요청의 배송 예정일과 수령 상태, 배정 창고 | 대시보드 · 신규 구매요청 · 내 구매 내역 · 사용법/업데이트 |
| [BK](http://127.0.0.1:3001/workspace-preview?view=bk) | 회사와 창고를 아우르는 전체 구매 장부 | 전체 구매 내역 · 사용법/업데이트 |

개발 서버의 `/admin`에서도 미리보기를 열 수 있다. 세 화면은 기존 사이트와 같은 사이드바와 화면 스타일을 사용한다. 사이드바 하단에서 예시 역할을 전환할 수 있고 Admin의 첫 메뉴는 `Overview`다. 미리보기는 자체 예시 자료를 사용하며 입력값은 현재 화면에서만 유지한다.

[W.M 신규 요청](http://127.0.0.1:3001/workspace-preview?view=wm&section=new)에서 배정 창고를 선택하고 고객 청구 여부를 Yes 또는 No로 지정한다. Yes를 선택하면 고객사명이 필수다. `+ Add item`으로 요청 한 건에 여러 품목을 추가하며 각 품목에 이름, 수량, 링크/SKU, 메모를 입력할 수 있다. `Submit request`는 창고·청구 정보와 모든 품목을 요약해 보여준다. `Edit request`로 입력값을 유지한 채 수정하거나 `Confirm request`로 미리보기 확인을 마친다. 실제 저장과 발송은 후속 연동 범위다.

## 사진 계획과 기존 구현 대조

| 역할과 요구 | 기존 코드에서 확인한 내용 | 기능 단계에서 이어갈 일 |
| --- | --- | --- |
| Admin · 구매/배송 현황과 지연 경고 | 홈은 미종결 요청을 집계한다. 지연 집계는 요청의 필요일을 사용한다. 요청 상세에는 배송 예정일과 실수령일 필드가 있다. 직접구매 초안은 별도 테이블에 있다. | 요청과 직접구매를 포함하는 주문별 배송 현황을 구성한다. 예상일 미등록, 지연, 수령을 구분한다. |
| Admin · 처리할 요청과 전체 요청 내역 | 요청 목록·검색·상태 필터·상세·검토 동작이 있다. 홈의 내 할 일은 담당 역할과 일치하는 행만 보여준다. 현재 다음 작업을 계산하는 함수는 Admin을 반환하지 않는다. | Admin 처리함에 들어올 구매담당 작업을 명시한다. 기존 요청 상세와 활동 로그를 재사용한다. |
| Admin · 요청 품목 복수 선택과 자유 구매 | 요청은 한 행에 한 품목이다. 직접구매 입력은 여러 구매 줄, 첨부, OCR, 초안 저장을 지원한다. 구매 헤더의 선택적 요청 참조는 하나이며 현재 초안 입력은 이를 채우지 않는다. | 구매 줄과 원요청의 연결을 설계한다. 요청 없는 자유 구매와 이미 저장된 초안도 같은 장부에서 다룬다. |
| Admin · BK 이메일 | 요청 상세에서 요청 한 건을 Graph로 보내는 코드와 수신자 설정이 있다. 구매 단위의 발송 시도 테이블도 정의돼 있다. | 구매 한 건의 여러 품목과 직접구매를 담는 메일을 연결한다. 재인증 후 복귀, 발송 실패와 중복 발송을 다룬다. |
| Admin · 전체 구매 완료 내역 | 요청 목록에서 종결 상태를 조회할 수 있다. 직접구매 초안까지 아우르는 확정 구매 장부 화면이 없다. | 확정된 구매를 구매번호 단위로 표시한다. 배송 상태와 회계 전달 상태를 따로 유지한다. |
| Admin · 회사/창고 권한 | 앱 역할·카테고리·BK 수신자 관리 화면이 있다. 현재 사용자 역할 변경 API는 super admin 권한을 확인한다. 계정별 창고 배정 UI나 저장 모델은 창고 앱에 없다. | 대상 관리자의 권한 범위를 정하고 계정과 회사/창고 ID를 연결한다. |
| W.M · 배정 창고에서 복수 품목 구매요청 | 기존 신규 요청은 회사별 창고를 읽고 단일 품목을 저장한다. 고객 청구는 기본값이 아니오이며 기존 고객 ID를 선택한다. | 배정 창고 범위를 확인하고 확인된 요청과 모든 품목을 함께 저장한다. 요청 단위 청구 여부와 입력한 고객사명을 기존 고객 자료에 연결할 기준을 정한다. |
| W.M · 내 배송 현황, 예정일, 구매 이력 | requester의 목록은 본인 이메일로 요청을 필터링한다. 요청 상세에도 소유자 표시 검사가 있다. 홈은 다음 할 일 중심이다. | 내 요청과 실제 주문 품목의 연결을 따라 배송/완료 내역을 표시한다. 합산 구매에서도 다른 신청자의 품목이 섞이지 않게 한다. |
| BK · 전체 주문 조회 | 기존 회계 큐는 `purchase_requests` 중 `awaiting_bookkeeping`, `accounting_recorded` 두 상태에 한정된다. 요청 상세에는 회계 처리 동작이 있다. | BK 첫 화면을 전체 구매 장부로 구성한다. 사진에서 지운 배송 대시보드는 메뉴에서 제외했다. 기존 회계 큐와 직접구매도 전환 시 고려한다. |
| 공통 · 사용법과 업데이트 | 기존 창고 앱에는 역할별 사용법/업데이트 페이지가 없다. UI 언어는 영어로 고정돼 있다. | 일반 사용법과 역할별 안내를 나눈다. 변경 내역을 게시하는 방법은 기능 단계에서 정한다. |

## 권한과 창고 기준

| 화면에 표시할 역할 | 현재 앱 역할과의 대응 | 요청/조회 범위 |
| --- | --- | --- |
| Admin | `admin` | 전체 구매 운영. 회사/창고 배정 관리 주체는 기존 super admin 정책과 함께 결정한다. |
| W.M | 기존 `requester`에 대응하는 화면 | 배정 시설에서 요청, 본인 요청에 연결된 품목 조회 |
| BK | 기존 `bookkeeping`에 대응하는 화면 | 모든 회사의 확정 구매 조회 |

현재 운영 코드에는 `purchasing`과 `operations` 역할도 있다. 구매 처리와 PO 입력에 쓰이므로 세 화면의 이름을 근거로 기존 계정을 재분류하거나 권한을 넓히지 않는다. 계정 조회는 UUID 체계와 기존 이메일 체계를 모두 고려한다.

| 회사 | 사진의 시설 | 구현 연결 시 사용할 자료 |
| --- | --- | --- |
| AFS | Surrey | 기존 시드에 도시가 Surrey, 시설명이 Surrey Office인 행이 있다. |
| TNT | Biscayne, Pickering, Cambridge | 기존 시설 시드와 일치한다. |
| ZFS | Fontana | 기존 시설 시드와 일치한다. |

예시 W.M은 AFS Surrey 한 곳에 배정했다. 실제 배정은 표시 이름 대신 `utility_locations.id`와 계정 ID로 관리할 예정이다. 초기 SQL에는 인증 사용자에게 넓게 적용되는 구매·첨부 정책이 있다. 실제 데이터 연결 전 운영 정책을 대조하고, 조회·변경·첨부 접근에 소유자와 시설 범위를 적용해야 한다.

## 다음 개발 순서

1. **세 화면 구성 확정.** 로컬 초안에서 Admin의 요청 묶음/자유 구매와 BK 전달 위치, W.M의 요청 창고와 본인 이력, BK의 전체 장부 열을 확인한다. 공통 사용법과 역할별 업데이트도 이 단계에 포함한다.
2. **업무 기준 결정.** 초안에서 ‘구매 완료’는 주문을 확정해 장부에 기록한 시점으로 해석했다. 수령일과 BK 발송일은 별도로 표시한다. 지연 예시는 배송 예정일이 지난 미수령 주문이다. 구매 확정 시점, 예정일이 없는 주문의 처리, 여러 회사/창고의 품목을 한 구매로 묶을 수 있는지, BK 메일 발송 시점을 기능 연결 전에 결정한다.
3. **기능 연결.** 세 화면 구성이 완료된 뒤 계정/창고 범위와 요청-구매 줄 연결부터 구현한다. 이어서 Admin 구매 기록·지연 집계·BK 전달, W.M 시설 제한·본인 내역, BK 전체 장부 순으로 연동한다. 구형 요청에서 기록한 주문과 직접구매가 중복 집계되지 않도록 기존 주문·초안의 연결 기준을 정한다.
4. **기능 테스트와 배포.** 같은 창고의 서로 다른 요청자, 미배정 시설, 여러 요청을 묶은 구매, 요청 없는 구매, 미수령/지연/수령, BK 발송 실패·재시도, 기존 purchasing/operations의 PO 흐름을 검증한다. 배포 시 창고 프로젝트 `afs-admin-rovv`와 Root Directory `warehousing`을 확인하고 Vercel CLI로 배포한다.

## 코드 진입점

모든 경로는 이 문서가 있는 `warehousing/` 기준이다.

| 범위 | 파일 |
| --- | --- |
| 미리보기 진입·역할별 조립, 메뉴, 예시 자료 | [page.tsx](app/workspace-preview/page.tsx) · [navigation.ts](app/workspace-preview/navigation.ts) · [samples.ts](app/workspace-preview/samples.ts) |
| 재사용할 조회·입력 화면과 스타일 | [PurchaseViews.tsx](components/workspaces/PurchaseViews.tsx) · [W.M 요청 및 확인](components/workspaces/ManagerRequestForm.tsx) · [WorkspaceForms.tsx](components/workspaces/WorkspaceForms.tsx) · [공용 사이드바](app/components/WarehouseSidebar.tsx) · [workspace.module.css](components/workspaces/workspace.module.css) |
| 기존 홈·메뉴·역할 판정 | [홈](app/page.tsx) · [Shell](app/components/Shell.tsx) · [Providers](app/providers.tsx) |
| 요청·배송·구매 초안 | [요청 목록](components/RequestList.tsx) · [요청 양식](components/RequestForm.tsx) · [상세 섹션](components/RequestDetailSections.tsx) · [상태 계산](lib/purchaseRequestStatus.ts) · [구매 입력](app/purchases/new/page.tsx) |
| 회계·관리 | [기존 BK 큐](app/bookkeeping/page.tsx) · [요청 메일](components/SendToBookkeepingButton.tsx) · [기존 Admin](app/admin/page.tsx) · [사용자 권한 API](app/api/admin/users/route.ts) |
| 데이터 모델 | [요청](../supabase/warehousing_purchase_requests.sql) · [구매·품목·발송 시도](../supabase/warehousing_purchases.sql) · [기존 시설](../supabase/phase2_utility_management.sql) · [첨부 정책](../supabase/warehousing_storage_policies.sql) |
