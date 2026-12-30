# fluffy-github

나에게 리뷰가 요청된 GitHub PR을 모아 보고, 에이전트에게 분류와 정리를 맡기는 macOS 앱입니다.

- **목록**: 나에게 리뷰가 요청된 열린 PR 전부와, 최근 24시간 안에 병합·닫힘·내 리뷰로 끝난 PR을 보여 줍니다. 줄 오른쪽에 PR이 만들어진 시각과 마지막으로 바뀐 시각이 나옵니다. 5분마다 GitHub에서 다시 읽고, **갱신**을 누르면 바로 읽습니다.
- **상태**: Review required, Approved, Changes requested, Draft, Merged, Closed. 이름, 색, 아이콘은 GitHub과 같습니다. 내가 승인했거나 리뷰한 PR은 따로 표시하고, 승인한 PR은 왼쪽에 초록 선, 내가 댓글을 쓴 PR은 파란 선이 붙습니다. 둘 다면 두 선이 나란히 나옵니다.
- **기간**: 최근 1일, 1주, 1개월 또는 고른 날짜 사이에 변경된 PR만 봅니다. 끝난 PR은 지난 하루 치만 불러옵니다.
- **너비**: 조절한 목록과 채팅의 너비를 다음 실행에도 유지합니다.
- **묶어 보기**: 저장소별, 시간대별, 요청자별로 묶고 접거나 폅니다. 고른 방식은 다음 실행에도 유지됩니다.
- **상세**: PR을 누르면 본문, 검사, 바뀐 파일, 리뷰와 댓글을 읽어 오고 목록의 상태도 최신으로 바꿉니다. PR마다 탭이 하나씩 열립니다. `#1234`와 PR 링크는 같은 탭에서 열리며 뒤로·앞으로 이동할 수 있습니다. ⌘를 누르고 클릭하면 새 탭에 열립니다. 탭은 드래그해 순서를 바꾸고, 오른쪽 버튼 메뉴로 현재 탭이나 다른 탭을 모두 닫습니다.
- **분류**: 에이전트가 미분류 PR을 지금·나중에·건너뛰기로 나누고 이유를 한 줄로 남깁니다.
- **문서**: 만들어 둔 PR은 목록 오른쪽 위 모서리에 파란 삼각형이 붙습니다. 에이전트가 PR을 읽고 바뀐 내용, 먼저 볼 곳, 확인할 점, 검증 상태를 HTML 한 장으로 정리합니다. 앱에서 바로 보고, 브라우저로 열어 PDF로 저장할 수 있습니다.
- **변경**: 상세 옆의 **변경**에서 파일별 diff를 봅니다. 400줄이 넘게 바뀐 파일은 접힌 채로 열리고, 파일을 한꺼번에 접거나 펼 수 있습니다. 왼쪽 파일 트리에서 파일을 누르면 그 파일로 가며, 트리는 숨길 수 있습니다.
- **승인**: 상세의 **승인**이나, 여러 개를 체크한 뒤 나오는 **N건 승인**을 누르면 한 번 더 묻고 GitHub에 승인합니다. 목록이나 상세를 읽은 뒤 새 커밋이 올라온 PR은 승인하지 않고 알려 줍니다.
- **고르기**: "자동으로 승인해도 되는 PR을 골라 줘"처럼 부탁하면 에이전트가 목록에서 해당 PR을 체크하고 이유를 답합니다. 이어서 보내는 메시지에는 체크한 PR이 첨부됩니다. 고르는 것만으로는 GitHub에 아무 일도 생기지 않습니다. 반대로 "지금 보이는 PR", "체크한 PR"이라고 하면 에이전트가 필터를 거쳐 목록에 나온 PR과 체크 상태를 읽습니다.
- **이미지**: PR 상세의 이미지를 바로 보여 주고, 누르면 브라우저에서 원본을 엽니다. 동영상은 링크로 남습니다.
- **Mermaid**: PR 상세, 채팅, 문서의 Mermaid 코드 블록을 차트로 그립니다.
- **Gherkin**: "테스트 코드를 BDD Gherkin 형식으로 출력해 줘"라고 하면 답을 feature 모양으로 보여 주고 표는 표로 그립니다. 문서에 든 Gherkin 코드 블록도 같은 모양입니다.
- **채팅**: 체크한 PR(없으면 보고 있는 PR)이 메시지에 첨부되고, 입력란의 X로 뺄 수 있습니다. **도구 호출**을 켜면 에이전트가 쓴 도구와 결과가 대화에 나옵니다. 답에 나온 PR 링크는 앱 안에서 열리고 다른 링크는 브라우저에서 열립니다.

## 준비

- `gh`를 설치하고 `gh auth login`으로 로그인합니다. Homebrew로 설치한 `gh`는 앱이 알아서 찾습니다. 다른 곳에 있으면 오른쪽 위 **설정**에서 절대 경로를 적거나 파일을 고르세요. Finder에서 연 앱은 터미널의 `PATH`를 받지 못합니다.
- 에이전트를 쓰려면 Agentic Workbench 앱이 `/Applications`에 있어야 합니다. 없어도 목록은 보입니다.

## 개발

```sh
git submodule update --init
pnpm install
pnpm dev          # 개발 실행
pnpm check-types && pnpm test
pnpm release:mac  # target/release/bundle/macos/fluffy-github.app
```

개발 서버 포트는 1430입니다. Agentic Workbench 서버가 정해진 포트의 창만 받아서 box.md, agent-work-summary와 같은 포트를 쓰므로 함께 띄울 수 없습니다.

`tauri dev --runner cargo-gc`는 Rust 코드가 바뀌어 다시 시작할 때 이전 앱을 끄지 않습니다. 창이 여러 개 보이면 오래된 것을 직접 닫으세요.

## 버전 정책과 macOS 릴리스 설치

다른 fluffy 앱과 같이 CalVer `YYYY.M.PATCH`를 사용합니다. 월은 앞에 0을 붙이지 않고, PATCH는 매월 0에서 시작해 같은 달에 릴리스할 때마다 1씩 올립니다. 2026년 12월의 첫 릴리스는 `2026.12.0`, 그다음은 `2026.12.1`입니다. 버전을 적는 파일과 커밋·태그 규칙은 [AGENTS.md](AGENTS.md#releases)에 있습니다.

```sh
pnpm check-types && pnpm test
pnpm release:mac
# 실행 중인 앱을 끄고, 기존 /Applications/fluffy-github.app이 있으면 휴지통으로 옮긴 뒤 설치합니다.
ditto target/release/bundle/macos/fluffy-github.app /Applications/fluffy-github.app
open /Applications/fluffy-github.app
```

## 구조

| 파일 (`apps/fluffy-github`) | 하는 일 |
|---|---|
| `src-tauri/src/github.rs` | `gh` 실행. 앱이 GitHub를 읽고 쓰는 곳은 여기뿐이고, 쓰는 기능은 승인 하나입니다 |
| `src-tauri/src/store.rs` | 분류, 문서, 설정 저장 (`~/Library/Application Support/com.yoophi.fluffy-github`) |
| `src-tauri/src/mcp.rs` | 에이전트가 쓰는 도구 7개: 목록, 화면에 보이는 목록과 체크, PR 읽기, 분류, 선택, 문서 읽기, 문서 저장 |
| `src-tauri/src/agent.rs` | Agentic Workbench 서버 연결 |
| `src/pages/review-requests` | 목록, 문서, 채팅 화면 |

## 안전장치

- 앱이 GitHub에 쓰는 것은 승인 단추 하나이고, 앱이 에이전트에게 주는 도구에는 쓰는 기능이 없습니다. 에이전트가 승인·댓글·머지를 할 때는 자기 `gh`를 씁니다. 에이전트에게는 올릴 내용을 먼저 보여 주고 사용자가 답한 뒤에만 실행하라고 지시합니다.
- 실행 직전의 확인 단추는 에이전트 설정에 달려 있습니다. Codex 설정에 `approvals_reviewer = "auto_review"`가 있으면 Codex가 스스로 승인해 단추가 뜨지 않으므로, 위 지시가 유일한 안전장치입니다.
- 에이전트는 홈 폴더가 아닌 앱 데이터 폴더에서 돕니다. 홈의 `.claude/settings.local.json`에 허용된 명령이 적용되지 않게 하려는 것입니다.
- PR 내용은 남이 쓴 글이라 문서에서 스크립트와 외부 이미지를 막습니다.
