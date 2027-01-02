# fluffy-github

나에게 리뷰가 요청된 GitHub PR을 모아 보고, 에이전트에게 분류와 정리를 맡기는 macOS 앱입니다.

- **목록**: 나에게 리뷰가 요청된 열린 PR 전부와, 최근 24시간 안에 병합·닫힘·내 리뷰로 끝난 PR을 보여 줍니다. 줄 오른쪽에 PR이 만들어진 시각과 마지막으로 바뀐 시각이 나옵니다. 5분마다 GitHub에서 다시 읽고, **갱신**을 누르면 바로 읽습니다.
- **상태**: Review required, Approved, Changes requested, Draft, Merged, Closed. 이름, 색, 아이콘은 GitHub과 같습니다. 내가 승인했거나 리뷰한 PR은 따로 표시하고, 승인한 PR은 왼쪽에 초록 선(Review required로 남아 있어도 배경은 Approved 색), 내가 댓글을 쓴 PR은 파란 선이 붙습니다. 둘 다면 두 선이 나란히 나옵니다.
- **기간**: 최근 1일, 1주, 1개월 또는 고른 날짜 사이에 변경된 PR만 봅니다. 끝난 PR은 지난 하루 치만 불러옵니다.
- **너비**: 조절한 목록과 채팅의 너비를 다음 실행에도 유지합니다.
- **보드**: 위쪽의 **보드**를 누르면 PR을 카드로 만들어 상태별 열에 놓습니다. 카드를 누르면 상세가 보드 위에 모달로 열리고, 띄워 둔 채로 채팅을 쓸 수 있습니다. 모달의 위/아래 화살표로 같은 열의 앞뒤 PR로 넘어갑니다. 검색, 필터, 묶어 보기, 체크는 목록과 같이 쓰고, 고른 보기는 다음 실행에도 유지됩니다. 상태는 GitHub에서 정해지므로 카드를 끌어 옮길 수는 없습니다.
- **묶어 보기**: 저장소별, 시간대별, 요청자별로 묶고 접거나 폅니다. 고른 방식은 다음 실행에도 유지됩니다.
- **상세**: PR을 누르면 본문, 검사, 바뀐 파일, 리뷰와 댓글을 읽어 오고 목록의 상태도 최신으로 바꿉니다. 제목 아래에 지금 승인한 사람을 보여 줍니다. PR마다 탭이 하나씩 열립니다. `#1234`와 PR 링크는 같은 탭에서 열리며 뒤로·앞으로 이동할 수 있습니다. ⌘를 누르고 클릭하면 새 탭에 열립니다. 탭은 드래그해 순서를 바꾸고, 오른쪽 버튼 메뉴로 현재 탭이나 다른 탭을 모두 닫습니다.
- **분류**: 에이전트가 미분류 PR을 지금·나중에·건너뛰기로 나누고 이유를 한 줄로 남깁니다.
- **라벨**: 상세 제목 아래에서 라벨을 달고 뗍니다. 이 앱에만 보이고 GitHub에는 남지 않으며, 목록에도 표시되고 이름으로 찾을 수 있습니다. 라벨을 단 뒤 새 커밋이 올라오면 점선에 "이전 커밋"으로 바뀝니다. 에이전트도 라벨을 달 수 있어서 "리뷰 필요한 PR 중 자동 승인해도 이슈 없는 항목에 라벨을 달고, 사람 리뷰가 필요한 PR은 문서로 정리해 줘"라고 부탁할 수 있습니다. 가르는 기준은 `src-tauri/skills/pr-approval-check/SKILL.md`에 있습니다. 라벨만으로 승인되지는 않습니다.
- **자동 요청**: **설정**에서 켜면 5분마다 목록을 새로 고친 뒤, 새로 올라온 PR의 분류나 리뷰 문서를 에이전트에게 채팅으로 요청합니다. 둘을 따로 켤 수 있고 처음에는 꺼져 있습니다. 켤 때 이미 목록에 있던 PR은 빼고, 문서는 리뷰가 필요한 PR만 한 번에 5건까지 만듭니다. 같은 PR을 두 번 요청하지 않으므로, 실패한 것은 버튼으로 다시 맡기세요.
- **문서**: 만들어 둔 PR은 목록 오른쪽 위 모서리에 파란 삼각형이 붙습니다. 에이전트가 PR을 읽고 목표와 해결하는 문제, 고객 입장에서 달라지는 점, 변경 전후 흐름(Mermaid), 기능 시나리오(Gherkin, 비즈니스 기능일 때), 먼저 볼 곳, 확인할 점, 검증 상태를 HTML 한 장으로 정리합니다. 채팅에서 "리뷰 필요한 PR 문서 만들어 줘"라고 하면 목록에서 리뷰가 필요한 PR마다 만듭니다. 이미 만든 문서는 GitHub의 지금 상태와 비교해, 바뀐 것이 없으면 갱신할 필요가 없다고 알려 줍니다. 쓰는 기준은 `src-tauri/skills/pr-review-document/SKILL.md`에 있고, 앱을 켤 때 에이전트의 작업 폴더에 스킬로 넣습니다. 앱에서 바로 보고, 브라우저로 열어 PDF로 저장할 수 있습니다.
- **변경**: 상세 옆의 **변경**에서 파일별 diff를 봅니다. 400줄이 넘게 바뀐 파일은 접힌 채로 열리고, 파일을 한꺼번에 접거나 펼 수 있습니다. 왼쪽 파일 트리에서 파일을 누르면 그 파일로 가며, 트리는 숨길 수 있습니다.
- **승인**: 상세의 **승인**이나, 여러 개를 체크한 뒤 나오는 **N건 승인**을 누르면 한 번 더 묻고 GitHub에 승인합니다. 목록이나 상세를 읽은 뒤 새 커밋이 올라온 PR은 승인하지 않고 알려 줍니다.
- **고르기**: "자동으로 승인해도 되는 PR을 골라 줘"처럼 부탁하면 에이전트가 목록에서 해당 PR을 체크하고 이유를 답합니다. 이어서 보내는 메시지에는 체크한 PR이 첨부됩니다. 고르는 것만으로는 GitHub에 아무 일도 생기지 않습니다. 반대로 "지금 보이는 PR", "체크한 PR"이라고 하면 에이전트가 필터를 거쳐 목록에 나온 PR과 체크 상태를 읽습니다.
- **이미지**: PR 상세의 이미지를 바로 보여 주고, 누르면 브라우저에서 원본을 엽니다. 동영상은 링크로 남습니다.
- **Mermaid**: PR 상세, 채팅, 문서의 Mermaid 코드 블록을 차트로 그립니다.
- **Gherkin**: "테스트 코드를 BDD Gherkin 형식으로 출력해 줘"라고 하면 답을 feature 모양으로 보여 주고 표는 표로 그립니다. 문서에 든 Gherkin 코드 블록도 같은 모양입니다.
- **채팅**: 체크한 PR(없으면 보고 있는 PR)이 메시지에 첨부되고, 입력란의 X로 뺄 수 있습니다. 입력란에서 위/아래 화살표를 누르면 전에 보낸 메시지를 불러옵니다(최근 50개, 다음 실행에도 유지). **도구 호출**을 켜면 에이전트가 쓴 도구와 결과가 대화에 나옵니다. 답에 나온 PR 링크는 앱 안에서 열리고 다른 링크는 브라우저에서 열립니다.

## 준비

- `gh`를 설치하고 `gh auth login`으로 로그인합니다. Homebrew로 설치한 `gh`는 앱이 알아서 찾습니다. 다른 곳에 있으면 오른쪽 위 **설정**에서 절대 경로를 적거나 파일을 고르세요. Finder에서 연 앱은 터미널의 `PATH`를 받지 못합니다.
- 에이전트를 쓰려면 Agentic Workbench 앱이 `/Applications`에 있어야 합니다. 없어도 목록은 보입니다.

## 핸드폰에서 보기

밖에서 핸드폰으로 PR 목록과 리뷰 문서를 읽고, 문서를 만들어 달라고 하고, 다 되면 알림을 받습니다. 승인은 **GitHub에서 열기**로 GitHub 앱에 가서 합니다. 앱은 `127.0.0.1:1431`에만 서버를 열고, Cloudflare Tunnel이 공개 주소와 이어 주며, Cloudflare Access가 로그인을 받습니다. Mac이 깨어 있고 이 앱과 `cloudflared`가 떠 있어야 합니다.

PR 목록과 문서가 Cloudflare 서버를 지나갑니다. 회사 정책에 맞는지 먼저 확인하세요. Cloudflare에 올린 도메인이 하나 필요합니다.

1. **Access를 먼저 만듭니다.** [Zero Trust](https://one.dash.cloudflare.com)에서 self-hosted 애플리케이션을 만들고 공개 주소(예: `pr.example.com`)를 넣습니다. 정책은 Allow, 조건은 본인 이메일 하나로 합니다. 로그인 방법은 **Integrations → Identity providers**에서 One-time PIN을 더하면 됩니다. Cloudflare가 인증번호 메일을 직접 보내므로 메일 서버는 필요 없고, 정책에 맞는 이메일에만 보냅니다. 쿠키 설정에서 HttpOnly를 켜고 SameSite를 Lax로 둡니다. 만든 뒤 나오는 **AUD 태그**와 팀 이름(`<팀>.cloudflareaccess.com`)을 적어 둡니다.
2. 터널을 만듭니다.
   ```sh
   cloudflared tunnel login
   cloudflared tunnel create fluffy-github
   ```
3. `~/.cloudflared/config.yml`을 씁니다. `access` 부분이 로그인하지 않은 요청을 `cloudflared`에서 한 번 더 막습니다.
   ```yaml
   tunnel: <터널 ID>
   credentials-file: /Users/<사용자>/.cloudflared/<터널 ID>.json
   ingress:
     - hostname: pr.example.com
       service: http://127.0.0.1:1431
       originRequest:
         access:
           required: true
           teamName: <팀>
           audTag:
             - <AUD 태그>
     - service: http_status:404
   ```
4. 앱의 **설정 → 핸드폰에서 보기**를 켜고 공개 주소, 팀 이름, AUD 태그, 이메일을 적습니다.
5. 주소를 잇고, 로그인할 때마다 뜨게 합니다.
   ```sh
   cloudflared tunnel route dns fluffy-github pr.example.com
   cloudflared service install
   # 만들어진 항목에 `tunnel run`이 빠져 있어 터널이 바로 꺼지므로 넣고 다시 띄웁니다.
   P=~/Library/LaunchAgents/com.cloudflare.cloudflared.plist
   /usr/libexec/PlistBuddy -c "Add :ProgramArguments: string tunnel" -c "Add :ProgramArguments: string run" $P
   launchctl bootout gui/$(id -u)/com.cloudflare.cloudflared; launchctl bootstrap gui/$(id -u) $P
   cloudflared tunnel info fluffy-github   # 접속이 보이면 된 것입니다.
   ```
6. 핸드폰 브라우저로 주소를 열어 로그인하고, 공유 메뉴에서 **홈 화면에 추가**합니다. 홈 화면 아이콘으로 연 뒤 종 모양 단추에서 알림을 켭니다. 아이폰은 iOS 16.4 이상이고 홈 화면에서 연 앱만 알림을 받습니다.

### 핸드폰에서 에이전트와 대화하기

설정의 **에이전트와 대화하기**를 켜면 Mac 창의 대화가 핸드폰에도 보이고, 핸드폰에서 코드와 PR에 대해 물어볼 수 있습니다. PR 화면의 **물어보기**는 그 PR을 붙여 보냅니다. 에이전트가 다른 일을 하고 있으면 끝난 뒤에 보냅니다.

핸드폰에서 온 말은 읽기 전용이고 `gh`와 `git`의 로그인이 빠진 에이전트 세션이 답합니다. 승인, 댓글, 머지, 푸시는 여기서 되지 않으니 GitHub 앱에서 합니다. Mac에서 말을 걸면 같은 대화를 평소 권한으로 이어 갑니다. 에이전트가 허락을 구하면 핸드폰에는 제목만 보이고, 단추는 Mac에 있습니다.

핸드폰을 잃어버리면 Zero Trust의 사용자 화면에서 본인 세션을 Revoke하고, 앱 설정에서 그 기기의 알림을 지웁니다. 들어온 요청은 앱 데이터 폴더의 `remote.log`에 남습니다.

`pnpm dev`로 띄운 앱은 `dist`의 핸드폰 화면을 보여 주므로 먼저 `pnpm build`를 실행하세요.

## 개발

```sh
git submodule update --init
pnpm install
pnpm dev          # 개발 실행
pnpm check-types && pnpm test
pnpm release:mac  # target/release/bundle/macos/fluffy-github.app
```

개발 서버 포트는 1430입니다. Agentic Workbench 서버가 정해진 포트의 창만 받아서 box.md, agent-work-summary와 같은 포트를 쓰므로 함께 띄울 수 없습니다.

개발 실행에는 [react-grab](https://github.com/aidenybai/react-grab)이 켜져 있습니다. ⌘C를 누른 채 화면 요소를 클릭하면 그 요소와 컴포넌트, 소스 파일이 복사되어 코딩 에이전트에 붙여 넣을 수 있습니다. 릴리스 앱에는 들어가지 않습니다. 설치해서 쓰는 앱에도 넣으려면 `pnpm release:mac:react-grab`으로 빌드합니다. 화면이 개발용 빌드라 앱이 더 크고 느립니다.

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
| `src-tauri/src/mcp.rs` | 에이전트가 쓰는 도구 10개: 목록, 화면에 보이는 목록과 체크, PR 읽기, 저장소의 코드 읽기와 찾기, 분류, 라벨, 선택, 문서 읽기, 문서 저장 |
| `src-tauri/src/remote.rs` | 핸드폰용 서버: Access 토큰 검증, 목록과 문서, 문서 요청, 대화, 알림 |
| `src-tauri/src/agent.rs` | Agentic Workbench 서버 연결 |
| `src/pages/review-requests` | 목록, 문서, 채팅 화면 |
| `src/pages/phone` | 핸드폰 화면 |

## 안전장치

- 앱이 GitHub에 쓰는 것은 승인 단추 하나이고, 앱이 에이전트에게 주는 도구에는 쓰는 기능이 없습니다. 에이전트가 승인·댓글·머지를 할 때는 자기 `gh`를 씁니다. 에이전트에게는 올릴 내용을 먼저 보여 주고 사용자가 답한 뒤에만 실행하라고 지시합니다.
- 실행 직전의 확인 단추는 에이전트 설정에 달려 있습니다. Codex 설정에 `approvals_reviewer = "auto_review"`가 있으면 Codex가 스스로 승인해 단추가 뜨지 않으므로, 위 지시가 유일한 안전장치입니다.
- 에이전트는 홈 폴더가 아닌 앱 데이터 폴더에서 돕니다. 홈의 `.claude/settings.local.json`에 허용된 명령이 적용되지 않게 하려는 것입니다.
- PR 내용은 남이 쓴 글이라 문서에서 스크립트와 외부 이미지를 막습니다.
- 핸드폰용 서버는 처음에 꺼져 있습니다. 켜도 Cloudflare Access가 서명한 토큰의 서명, 대상, 발급자, 기한, 이메일을 요청마다 직접 확인하고, 하나라도 다르면 403으로 답합니다. 승인 기능은 없습니다. 문서 요청은 목록에 있는 PR 주소만, 한 번에 5건까지 받습니다.
- 에이전트에게 보낼 글은 대화를 따로 켰을 때만 받습니다(4,000자, 5건까지). 핸드폰에서 온 일을 하는 에이전트는 프로세스의 환경 변수로 `gh`와 `git`의 로그인을 막아, Codex나 Claude 설정이 `gh pr merge`를 묻지 않고 허용해도 실패합니다. 같은 Mac 사용자로 도는 프로세스라 에이전트가 일부러 환경 변수를 지우고 로그인을 되찾는 것까지는 막지 못합니다. 그러지 말라는 지시와 읽기 전용 권한이 그다음 안전장치입니다.
- 잠금 화면에 보이는 알림에는 저장소 이름과 번호만 넣습니다.
