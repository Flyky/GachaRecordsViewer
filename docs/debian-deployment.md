# Debian 部署指南：Docker 与原生 Node.js

适用于 0.2.0。以下命令面向 Debian 12／13 的 Bash，使用有 sudo 权限的账号。两种方式择一即可，默认 SQLite。已有部署请先看 [FGO 升级与迁移说明](r43-release.md)。

本文提供部署步骤，目标服务器上的验证由你自行进行。已有验证仅作为参考，不代表你的服务器、域名和网络已经验收。配置字段详见 [配置参考](deployment.md)，更完整的容器恢复流程见 [运维手册](operations.md)。

## 先确定访问地址与代码版本

- 仅本机访问：使用 `http://127.0.0.1:3000`；远程服务器可通过 SSH 转发 `ssh -L 3000:127.0.0.1:3000 用户@服务器` 后在自己电脑打开这个地址。
- 对外访问：建议域名加 HTTPS，示例为 `https://gacha.example.com`，替换为自己的域名。
- 配置中的 `server.public_url` 应填写实际完整地址，包括协议、主机、端口及子路径，例如 `https://xxx.com/gacha/`。首次启动可用 PUBLIC_URL 设置初始值，之后修改 config.toml；前端无需按路径重新构建。
- 从仓库获取源码，使用 `git rev-parse --short HEAD` 记录当前提交。不要上传 Windows 的 node_modules、真实记录、配置或密钥作为源码。

## 方案 A：Docker Compose

默认按 A2 启动 SQLite。若选 PostgreSQL，下载源码后直接按 A4 配置和启动，跳过 A2 的 SQLite 启动命令。

### A1. 安装 Docker

已有可用 Docker Engine 和 Compose v2 时跳过。下面使用 Docker 官方 Debian 软件源；已有其他来源的 Docker 时，先按官方文档检查包冲突，不要直接卸载正在使用的服务。[官方 Debian 安装说明](https://docs.docker.com/engine/install/debian/)

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl git
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc

. /etc/os-release
printf '%s\n' \
  'Types: deb' \
  'URIs: https://download.docker.com/linux/debian' \
  "Suites: $VERSION_CODENAME" \
  'Components: stable' \
  "Architectures: $(dpkg --print-architecture)" \
  'Signed-By: /etc/apt/keyrings/docker.asc' \
  | sudo tee /etc/apt/sources.list.d/docker.sources >/dev/null

sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker
sudo docker version
sudo docker compose version
```

后续 Docker 命令统一带 sudo，无需把用户加入 docker 组。Docker 方案不需要在宿主机安装 Node.js 或 pnpm。

### A2. 下载源码并配置 SQLite

```bash
sudo apt-get install -y git nano openssl
git clone https://github.com/Flyky/GachaRecordsViewer.git
cd GachaRecordsViewer
cp .env.example .env
nano .env
```

本机或 SSH 转发访问保持默认值：

```dotenv
BIND_ADDRESS=127.0.0.1
APP_PORT=3000
PUBLIC_URL=http://127.0.0.1:3000
USER_TIMEZONE=Asia/Shanghai
```

HTTPS 域名部署首次可设 `PUBLIC_URL=https://你的域名/gacha/`，端口保持只绑定 127.0.0.1，之后配置反向代理。局域网直接访问可将 BIND_ADDRESS 改为 0.0.0.0，PUBLIC_URL 改成服务器实际 IP 与端口；这种 HTTP 访问下 Token 自动复制可能不可用，可主动查看后手动复制。已有配置时，环境变量不再覆盖配置，后续修改容器数据卷中的 config.toml。

启动应用：

```bash
sudo docker compose up -d --build
sudo docker compose ps
sudo docker compose logs --tail=100 app
```

首次构建需下载官方 Node 镜像和 npm 包。运行镜像使用 Node.js 24.22.1 和 pnpm 11.25.0，应用为非 root 用户。配置、数据库和凭证主密钥保存在命名卷，不随重建容器消失。

### A3. 首次管理员登录

```bash
sudo docker compose cp app:/app/data/config.toml ./config.local.toml
sudo chmod 600 ./config.local.toml
sudo less ./config.local.toml
```

在 `[admin]` 中读取 password。浏览器直接访问 `/admin`，管理员用户名为 `admin`，普通页面没有管理入口。创建普通账号后，用初始密码 `12345678` 在 `/login` 登录；初始密码提醒可以暂时忽略。

不要把配置、数据库或 Token 发到公开位置。新配置已包含加密密钥，不另生成密钥或部署标记文件。普通数据导入在 `/data`，米游社账号、扫码及刷新在 `/accounts`，获取手册在 `/help/miyoushe`；子路径部署时这些地址均加上前缀，例如 `/gacha/admin`、`/gacha/data`。

### A4. 改用 PostgreSQL（可选）

以下用于首次配置 PostgreSQL。已有 SQLite 部署也允许沿用原数据目录，但需要按[配置参考](deployment.md)修改 config.toml 中的数据库驱动和 URL；仅更换 Compose 环境变量不会覆盖新格式配置，也不会自动搬迁数据。

```bash
cp deploy/postgres.env.example .env.postgres
chmod 600 .env.postgres
openssl rand -hex 24
nano .env.postgres
```

把生成的随机密码填入 POSTGRES_PASSWORD，并按访问方式填写 PUBLIC_URL。使用这个例子时密码为十六进制字符，可直接放入连接 URL。然后执行：

```bash
sudo docker compose --env-file .env.postgres -f compose.postgres.yaml up -d --build
sudo docker compose --env-file .env.postgres -f compose.postgres.yaml ps
sudo docker compose --env-file .env.postgres -f compose.postgres.yaml cp app:/app/data/config.toml ./config.local.toml
```

PostgreSQL 18.4 保存在单独命名卷，不发布宿主机 5432 端口，应用等数据库健康后启动。后续 start／stop／logs／备份等命令都要保留相同 `--env-file`、`-f` 和可选项目名 `-p`。

### A5. 常用操作与备份

```bash
# 停止／启动；不会删除数据卷
sudo docker compose stop app
sudo docker compose start app

# 查看日志
sudo docker compose logs -f --tail=100 app
```

SQLite 停机复制整个数据目录，目标备份目录应不存在：

```bash
mkdir -p backups
chmod 700 backups
BACKUP_DIR="./backups/$(date +%Y%m%d-%H%M%S)"
sudo docker compose stop app
sudo docker compose cp app:/app/data "$BACKUP_DIR"
sudo docker compose start app
```

PostgreSQL 还必须备份数据库。停止 app，复制 app-data，再在 postgres 容器中用 `pg_dump -Fc -f /tmp/gacha.dump` 写出转储并通过 compose cp 取回。对应完整命令和恢复到独立空卷的步骤见 [运维手册](operations.md)。

不要使用 `down -v` 清除生产持久卷。只导出 UIGF 不是整站备份：用户、配置和加密授权不在 UIGF 中。

## 方案 B：原生 Node.js + systemd

示例固定使用 `/opt/gacha-viewer` 放源码，`/var/lib/gacha-viewer` 放运行数据，`/var/cache/gacha-viewer` 放构建账号的缓存，服务用户为 gacha。路径或用户改名时，同步修改后面的 systemd 文件。

若选 PostgreSQL，在 B3 启动服务之前完成 B4，再回来启动服务。

### B1. 安装 Node.js 24 和 pnpm

已有合适的 Node.js 24 与 pnpm 11.25.0 时可以复用，但要相应调整服务的 Node 路径。以下将官方运行时安装到独立的 `/opt/gacha-node`，不依赖交互式 nvm。[Node.js 官方下载目录](https://nodejs.org/dist/v24.22.1/)

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl git nano openssl xz-utils build-essential python3

case "$(uname -m)" in
  x86_64) NODE_ARCH=x64 ;;
  aarch64) NODE_ARCH=arm64 ;;
  *) echo '此示例仅提供 x64 / arm64 下载方式'; exit 1 ;;
esac
NODE_VERSION=v24.22.1
DOWNLOAD_DIR="$(mktemp -d)"
cd "$DOWNLOAD_DIR"
curl -fSLO "https://nodejs.org/dist/$NODE_VERSION/node-$NODE_VERSION-linux-$NODE_ARCH.tar.xz"
curl -fSLO "https://nodejs.org/dist/$NODE_VERSION/SHASUMS256.txt"
sha256sum --check --ignore-missing SHASUMS256.txt
```

**确认校验成功后**，继续安装：

```bash
sudo tar -xJf "node-$NODE_VERSION-linux-$NODE_ARCH.tar.xz" -C /opt
sudo ln -sfnT "/opt/node-$NODE_VERSION-linux-$NODE_ARCH" /opt/gacha-node
export PATH="/opt/gacha-node/bin:$PATH"
sudo env "PATH=$PATH" /opt/gacha-node/bin/npm install --global pnpm@11.25.0
node --version
pnpm --version
```

应分别看到 v24.x 和 11.25.0。build-essential／python3 供 SQLite、Argon2 等原生依赖在缺少预编译包时构建；不要从 Windows 复制 node_modules。已有本机验收是 amd64，arm64 仍需你在目标机器自验。

### B2. 创建专用用户与构建源码

以下按首次创建示例执行；已有同名用户或目录时先确认其用途。

```bash
sudo useradd --system --user-group --home-dir /var/cache/gacha-viewer --no-create-home --shell /usr/sbin/nologin gacha
sudo install -d -o gacha -g gacha -m 0755 /opt/gacha-viewer
sudo install -d -o gacha -g gacha -m 0700 /var/lib/gacha-viewer /var/cache/gacha-viewer
sudo -H -u gacha git clone https://github.com/Flyky/GachaRecordsViewer.git /opt/gacha-viewer
sudo -H -u gacha env "PATH=/opt/gacha-node/bin:$PATH" sh -c 'cd /opt/gacha-viewer && pnpm install --frozen-lockfile && pnpm build'
```

源码、缓存和运行数据分开便于维护。数据目录不要求为空；缺少配置时按默认配置启动，缺少配置字段时自动补齐，不再校验旧部署标记。

### 直接通过 pnpm 运行

如果已经安装 Node.js 24 与指定的 pnpm，可在自己的源码目录以普通用户运行。使用这种方式可跳过 systemd 配置。

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

首次启动默认读写仓库根目录的 `data/config.toml`。已有部署若指定了 `GRV_DATA_DIR`，请继续沿用。停止后编辑配置并再次运行 `pnpm start`。部署在域名子路径时，按下文配置 `server.public_url` 和 Nginx。升级前备份实际数据目录，不要让两个进程同时运行。

### B3. 配置环境与 systemd

```bash
sudo install -o root -g root -m 0600 /opt/gacha-viewer/deploy/native.env.example /etc/gacha-viewer.env
sudo nano /etc/gacha-viewer.env
```

默认 SQLite 可使用：

```dotenv
NODE_ENV=production
GRV_DATA_DIR=/var/lib/gacha-viewer
HOST=127.0.0.1
PORT=3000
PUBLIC_URL=http://127.0.0.1:3000
USER_TIMEZONE=Asia/Shanghai
DATABASE_DRIVER=sqlite
```

这些变量只提供首次配置的初始值，环境文件由 systemd 读取，应用不会自行加载仓库中的 .env。后续修改 `/var/lib/gacha-viewer/config.toml` 即可；例如将 `[server].public_url` 设为实际的 `https://xxx.com/gacha/` 并配置下一节反向代理。

```bash
sudo install -o root -g root -m 0644 /opt/gacha-viewer/deploy/gacha-viewer.service /etc/systemd/system/gacha-viewer.service
sudo systemctl daemon-reload
sudo systemctl enable --now gacha-viewer
sudo systemctl status gacha-viewer --no-pager
sudo journalctl -u gacha-viewer -n 100 --no-pager
```

首次启动自动生成 `/var/lib/gacha-viewer/config.toml` 和 SQLite 数据库，管理员密码及加密密钥均保存在配置中。读取管理员密码：

```bash
sudo less /var/lib/gacha-viewer/config.toml
```

管理员及普通用户登录方式与 A3 相同。修改 config.toml 后用 `sudo systemctl restart gacha-viewer`；修改 .service 后先 daemon-reload 再重启。

修改管理员密码时先停止服务，用 `sudo nano /var/lib/gacha-viewer/config.toml` 修改 `[admin].password`，保持加密密钥不变，然后重新启动。Docker 方式先停止 app，复制原配置到本机、编辑后复制回 `app:/app/data/config.toml`，恢复文件所有者为 `node:node` 后启动；完整维护规则见 [运维手册](operations.md)。

### B4. 原生 PostgreSQL（可选）

在应用首次启动前配置。Debian 软件源提供的 PostgreSQL 主版本随发行版不同；本项目已实测的是 18.4，其他版本请自行确认，或选用前面的固定版本容器。

```bash
sudo apt-get install -y postgresql postgresql-client
sudo systemctl enable --now postgresql
sudo -u postgres createuser --pwprompt gacha_app
sudo -u postgres createdb --owner=gacha_app gacha_records
```

createuser 会交互询问数据库密码。然后编辑 `/etc/gacha-viewer.env`：

```dotenv
DATABASE_DRIVER=postgres
DATABASE_URL=postgresql://gacha_app:URL编码后的密码@127.0.0.1:5432/gacha_records
```

用实际密码替换占位文本；特殊字符必须按 URL 规则编码，随机十六进制密码则可直接使用。保留 GRV_DATA_DIR，那里存放配置与其中的加密密钥。数据库角色需拥有该专用数据库并可创建 public 中的表与 drizzle 迁移 Schema；服务自动建表，但不会创建数据库或角色。

如果已经启动过，直接修改 `/var/lib/gacha-viewer/config.toml` 的 `[database]` 为 `driver = "postgres"` 和 `url = "实际连接地址"`，重启即可初始化空 PostgreSQL 库。不需要换数据目录，也无需删文件；原 SQLite 文件保留，但其中的账号和记录不会自动搬迁。

### B5. 原生备份与恢复

SQLite 冷备示例：

```bash
BACKUP_DIR="/var/backups/gacha-viewer/$(date +%Y%m%d-%H%M%S)"
sudo install -d -m 0700 "$BACKUP_DIR"
sudo systemctl stop gacha-viewer
sudo cp -a /var/lib/gacha-viewer "$BACKUP_DIR/data"
sudo cp -a /etc/gacha-viewer.env "$BACKUP_DIR/gacha-viewer.env"
sudo systemctl start gacha-viewer
```

PostgreSQL 同样停应用、复制配置与数据目录，并在重启前增加逻辑备份（交互输入数据库密码）：

```bash
sudo pg_dump -h 127.0.0.1 -U gacha_app -W -d gacha_records -Fc -f "$BACKUP_DIR/gacha.dump"
```

恢复时先停止应用，将备份数据复制到一个**新的空目录**，例如 `/var/lib/gacha-viewer-restored`，将其所有者设为 gacha，并在环境文件中调整 GRV_DATA_DIR。保持原配置（包含加密密钥）和数据库来自同一组备份；旧格式备份还应保留外部密钥文件。

PostgreSQL 先创建新的空库再恢复，随后修改恢复目录的 config.toml 中 `[database].url`：

```bash
sudo -u postgres createdb --owner=gacha_app gacha_records_restored
sudo pg_restore -h 127.0.0.1 -U gacha_app -W -d gacha_records_restored --no-owner --exit-on-error "$BACKUP_DIR/gacha.dump"
```

恢复后再启动应用并自行核对。配置中的数据库若使用了绝对路径，也要对应调整；保留原加密密钥，否则无法解密已保存的 Token。

## 两种方式共用：HTTPS、升级与自行验证

### HTTPS 反向代理

如果通过现有 Nginx 域名的 `/gacha/` 访问，先停止应用，将 config.toml 的 `[server].public_url` 改成 `https://xxx.com/gacha/`，再启动。直接 pnpm start 时默认配置是仓库根目录下 `data/config.toml`，不需要额外 export。

将以下内容合并到现有 HTTPS 的 `server` 块（完整模板为 `deploy/nginx-subpath.conf.example`）：

```nginx
location = /gacha {
    return 308 /gacha/$is_args$args;
}

location /gacha/ {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    client_max_body_size 55m;
    proxy_read_timeout 180s;
}
```

`proxy_pass` 末尾不要添加 `/`，也不需要 rewrite，保持 `/gacha/` 转发给 Node。修改 Nginx 后运行 `sudo nginx -t`，通过再执行 `sudo systemctl reload nginx`。访问 `https://xxx.com/gacha/`，管理员入口为 `https://xxx.com/gacha/admin`。无需 proxy_cookie_path 或修改前端构建参数。

仓库提供 `deploy/Caddyfile.example`，可用于宿主机 Caddy：

```caddyfile
gacha.example.com {
    encode zstd gzip
    reverse_proxy 127.0.0.1:3000
}
```

替换域名，确保 DNS 指向服务器并允许访问 80／443。若使用 Debian 软件源的 Caddy，可按以下步骤手动安装并将配置写入 `/etc/caddy/Caddyfile`；已有 Caddy 配置时应合并站点，而不是覆盖其他站点：

```bash
sudo apt-get install -y caddy
sudo nano /etc/caddy/Caddyfile
sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
sudo systemctl enable --now caddy
sudo systemctl reload caddy
```

配置中的 server.public_url 必须为实际完整地址，修改后重启应用。Caddy 示例用于域名根路径；已有子路径可用前面的 Nginx 配置。以上只是提供操作说明，本轮没有在目标服务器安装代理或申请证书。

### 更新与回退

1. 记录当前提交／镜像并完成整组备份。
2. Docker 更新到所需源码提交后 `sudo docker compose up -d --build`，PostgreSQL 加上对应参数。
3. 原生运行先停止服务，以 gacha 用户更新选定源码提交，再按 B2 的 pnpm install／build 命令构建，最后启动服务。
4. 启动自动执行数据库结构迁移。结构升级后不能假设旧代码仍兼容；回退需要恢复升级前的整组备份与匹配版本。

数据库结构迁移不等于旧项目 JSON 迁移，后者明确不做。UIGF 用于记录交换，不包含账号和授权。生产数据卷、配置及主密钥应另行安全保管。

### FGO 国服初始化

在管理页面「资源数据 → FGO 国服」分别刷新物品字典和历史卡池。服务器不能直连 Atlas Academy 时，可以[手动导入资源](r33-fgo-resources.md)。管理页「功能控制」中的 FGO 在线功能默认开启，仅使用文件时可关闭。普通账号从 `/fgo/data` 导入登录 JSON 或御主备份，从 `/fgo/accounts` 管理 B 站授权。子路径部署示例为 `/gacha/fgo/data`。

请使用单个应用实例。文件导入不需要扫码，登录 JSON 上限 32 MiB，备份和履历上限 50 MiB。手动刷新可能使游戏掉线。升级、出站域名及离线验证见 [0.2.0 说明](r43-release.md)。

### 部署验证

```bash
curl -f http://127.0.0.1:3000/api/health
curl -f http://127.0.0.1:3000/api/ready
```

核对 health 的 version 和管理页版本。ready 只检查数据库。普通账号可先导入原神 UIGF 和 FGO 登录 JSON，分别验证游戏切换、查询、导出及重启后的数据保留。在线授权和手动刷新按需单独验证。

常见问题：

| 现象 | 检查 |
| --- | --- |
| 登录后无会话／Origin 错误 | config.toml 中 server.public_url 是否与实际协议／域名／端口／路径一致，是否仍从 HTTP 地址访问 |
| 原生服务找不到 node／pnpm | B1 的 /opt/gacha-node 链接与服务 ExecStart／PATH 是否一致 |
| 旧版本报 DATABASE_STATE_MISSING | 更新到简化配置版本后，修改 config.toml 的 driver 与 url 即可初始化空 PostgreSQL 库 |
| KEY_MISMATCH | 检查米游社凭证、B 站授权及加密订单，恢复与数据库配套的 config.toml。无加密数据时会自动更新密钥绑定并保留账号、记录 |
| FGO 无法新增授权或刷新 | 检查「功能控制」中的 FGO 在线开关。核对授权有效期、区服和[所需出站域名](r43-release.md) |
| FGO 只有卡池次数 | 登录文件只包含累计数据。另行导入履历或确认掉线风险后手动刷新 |
| FGO 文件上传返回 413 | 检查文件大小、筛选展开后的大小及各层反向代理请求体上限 |
| 原生模块加载失败 | 是否使用 Node 24、是否误复制其他平台 node_modules；重新在 Debian 安装并构建 |
| 数据库不通 | 驱动选择、URL 编码、PostgreSQL 服务／权限／连接规则是否正确 |
| Docker Hub／npm 下载失败 | 服务器能否访问官方源，Docker 与当前 shell 的代理是否配置正确 |
| 原神字典／历史卡池刷新失败 | 在[资源数据](r30-admin.md)中保存可用代理前缀，GitHub 直连失败后点击「是」使用代理。字典也可切换到 API。也可展开卡片「手动导入数据」，粘贴或上传，见 [操作说明](r25-manual-public-data.md) |
| 版本更新后新物品字典尚未收录 | 更新至 R27 后可先保存原始记录／卡池，等待字典解析；完整 UIGF 导出前可先下载可恢复的原始备份。本次有 0003 自动迁移，见 [升级说明](r27-dictionary-decoupling.md) |
| 米游社要求验证／授权过期 | 在官方 App 正常处理，再更新授权；已有历史保留 |
| 2026 年 11 月起扫码确认后失败／多个米游社功能失效 | 更新至 R28 并重新构建、重启，在账号页执行「重新校验」；有效 SToken 可换取 V2 凭证，见 [适配说明](r28-miyoushe-v2.md)，不要删除数据库或更换加密密钥 |
