# Hermes · 本机

本机标准版的可选渠道，使用 OrbStack、Apple 芯片 Mac 和 Node 24。执行流程见 [委派操作](../../docs/V1.9-INTEGRATED.md#hermes-本机执行)。不需要在宿主机安装 Python 包，也不向容器拷贝罗盘密钥。

## 部署和隔离验证

在仓库根目录运行。部署脚本只使用 image 子目录作为构建上下文。先在私有临时目录生成注册文件，通过检查后再交给本机标准版。

```sh
docker --context orbstack pull --platform linux/arm64 nousresearch/hermes-agent:stable
stage="$(mktemp -d)"
node integrations/hermes/install.mjs "$stage"
node integrations/hermes/verify.mjs "$stage/hermes-local.json"
NIUMA_HERMES_TEST_MANIFEST="$stage/hermes-local.json" node --test test/hermes-local.test.mjs
```

脚本检查上游镜像摘要，拒绝复用其他容器、同名普通存储卷或不匹配的镜像。stable 标签发生变动后，请在复核上游版本及接口兼容性后更新安装脚本锁定的摘要。首次部署可在 verify.mjs 的最后追加 `--restart-stage` 验证重启和持久性，已有任务运行时不要使用。测试只用临时数据库、模拟微信事件与模拟模型传输。实际使用需配置数字员工模型。

通过后，退出标准版，将注册文件按 0600 权限放入本机应用的 workspace 目录，再打开标准版。已有同名文件先核对，不自动覆盖。注册文件只包含协议版本、镜像和五个容器的完整 ID。不要复制到其他设备。停用前关闭相应的点名授权并改回其他渠道，退出标准版后移走该文件，再停止指定容器。无需删除卷、任务或数据库。

## 运行边界

- 容器名以 niuma-hermes- 开头，后缀为 follow、design、tender、test、review。各有同名加 -home 的独占卷，挂在 /opt/data。空闲时仅保留轻量进程，通过 docker exec 按单启动 Hermes Agent。每容器上限为 1 个 CPU、1 GiB 内存和 160 个进程。
- 非 root 用户，禁用外网、端口映射、宿主机目录挂载、Docker 套接字和额外权限。系统盘只读。委派会话在临时内存目录中运行，隔离使用历史。容器只通过标准输入输出和罗盘交换数据，内部回环服务随单结束。
- 罗盘检查容器身份、隔离配置、版本、设备状态、模型和授权。每一版委派只允许提交一次生成请求。API Key 始终由罗盘已有模型网关管理。关闭 OrbStack 或遇到异常时，不会自动切换到其他渠道。重新启动被手动停止的目标容器后，核对原单再重试。
