# 发布标准版与旧终端版的服务更新

稳定渠道使用 GitHub 仓库 `rockpanda/niuma`。客户端只读取最新正式发行的 `niuma-stable.json`，按已签名版本号下载同一标签下的 Apple Silicon 原生 ZIP。标签采用 `1.8.15` 形式。预览版不得设为 latest。

1. 在发布 Mac 的独立账号目录保管 Ed25519 私钥并安全备份。首次初始化使用 `node desktop/macos/sign-update.mjs --init`，将公钥固定在 `database/update-feed.mjs`。后续发版沿用原密钥。私钥不可放入仓库、交付目录或工作区。丢失私钥需重新部署信任锚。
2. 运行回归、前端构建、原生构建与启动器自检。以空目录为输出路径，运行 `NIUMA_LOCAL_RELEASE=1 bash desktop/macos/build-rc.sh "$out" "$runtime"`。
3. 运行 `node desktop/macos/sign-update.mjs "$out/Niuma-Compass-Local-$version-macOS-AppleSilicon.zip"`。随后运行 `node desktop/macos/check-update.mjs "$out"`，使用签名包和临时工作区演练。核对程序包文件清单、权限、代码签名和摘要。
4. 获得发布授权后推送已验收提交和标签，在同一 GitHub Release 草稿中上传原生 ZIP 与签名清单，可另附首次安装套件。核对后发布为最新正式版。不要在同一版本号替换二进制文件。
5. 用已安装版本的 `latest()` 和 `download()` 从公网回读，核对版本和完整性。可在本次发布的源码目录用上一版已安装程序复验。设置 `baseline` 为旧版 `workbench/database` 的绝对路径，发布前运行 `node desktop/macos/check-update.mjs "$out" "$baseline"`，发布后运行 `node desktop/macos/check-update.mjs --online "$baseline"`。两次都仅使用临时工作区及独立端口。两台设备在关于页检查状态。若出现启动故障，停止分发该版本，修复后使用更高版本号发布。

标准版使用 standard/active-release，旧终端版使用 launcher/active-release。各自独立验证并切换服务版本。原生菜单栏、启动脚本本身和开物独立技能包不随之替换。需要更换启动脚本或迁移数据库时应单独安排兼容性升级。程序从工作区外运行，自检只用临时库。试启动 45 秒超时，收到就绪消息并稳定 5 秒后才切换指针。失败版本会记录在本机，避免自动重复尝试。

标准版验收还需解压候选包，在仓库根执行 `node desktop/macos/check-standard.mjs "/解压目录/牛马罗盘本地版.app"`。它使用临时 HOME 和动态端口检查菜单管道、唤醒与数据回读。
