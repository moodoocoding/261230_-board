# 연구회 보드

공모에 선정된 교사연구회의 회장이 Windows PC 한 대에서 계획서와 회원 명단, 일정과 결과물, 예산과 증빙, 연말 보고를 관리하는 프로그램입니다. 서버와 회원 계정 없이 동작하며 기록은 `%LOCALAPPDATA%\ResearchBoard`에 저장합니다.

## 주요 기능

- 한글(HWP·HWPX) 계획서와 엑셀 명단에서 회원, 예산, 일정 후보 추출
- 일정과 출석, 과업별 결과물 수합
- 항목별 예산 편성, 집행 건별 사전 내부기안과 지출 관리
- 영수증·수령부·등록부 연결, 통장 거래 대조
- 결과보고서(DOCX), 정산서(XLSX), 증빙 PDF 출력
- 자동 백업과 암호화 백업

용어는 [GLOSSARY.md](GLOSSARY.md), 설계 결정은 [docs/adr](docs/adr)에 있습니다.

## 빌드

Windows x64와 Microsoft Edge WebView2 Runtime이 필요합니다. PowerShell에서 실행합니다.

```powershell
.\build.ps1 -Test
```

.NET 10 SDK가 없으면 `.\build.ps1 -GetSdk -Test`로 내려받아 빌드합니다. 실행 파일은 `release` 폴더에 저장됩니다.

시험에 쓰는 명단과 금액은 모두 가상 자료입니다. 정산 양식은 2026년 서식을 기준으로 하므로 제출 전에 해당 연도 서식을 확인하세요.

사용한 구성요소의 라이선스는 [구성요소 고지](docs/구성요소_고지.txt)에 있습니다.
