# 数字员工的隔离执行环境

适用于 Apple 芯片 Mac、OrbStack 和 Node 24。在仓库根目录执行。现有 Hermes 本机渠道继续独立工作。新的 `hermes-agent` 运行 Hermes AIAgent，提供终端和文件工具。`dsh` 运行 DeepSeek Harness SDK 及其原生运行时，使用 sdk-minimal 配置，提供文件读写、编辑、补丁和终端。两者均可多轮调用模型、执行脚本、生成和回读文件。

## 部署到独立开发工作区

1. 先按 [Hermes 环境说明](../hermes/README.md)验证 `niuma-hermes:local`。使用私有的临时目录 `$stage`，其中须有对应的 `hermes-local.json`。已部署过的机器可将该注册文件单独复制进新临时目录。无需复制模型密钥、微信配置或数据库。
2. 执行 `node integrations/employee-runners/install.mjs "$stage"`。安装器核对本地镜像 ID 和架构，下载并核对锁定的 SDK 与 Linux ARM64 runtime 0.3.0rc2。离线时可附加已缓存这两个 wheel 的目录作为第二个参数。构建过程断网。注册文件 `employee-runners.json` 只记录版本和镜像 ID，以 0600 独占创建，已有文件会阻止覆盖。
3. 启动使用该目录的开发工作台，在数字员工设置中选择新渠道。模型需支持多轮工具调用。变更岗位、模型、微信绑定或运行镜像后，原点名授权须重新核对。安装器不会启用自动派工或切换当前应用。

## 可复现实测

以下命令会产生真实模型请求及可能的费用。指定已授权的测试模型配置目录和完整的模型显示名。对比脚本只使用固定的虚构案例，按给定顺序串行执行。输出路径应为空目录。运行摘要包含模型用量，分享前请检查内容。

```sh
export MODEL_WORKSPACE="/path/to/test-model-workspace"
export COMPARE_MODEL="deepseek · deepseek-flash"
out="$(mktemp -d)"
node integrations/employee-runners/compare.mjs "$stage" "$out/A" hermes-agent dsh
node integrations/employee-runners/compare.mjs "$stage" "$out/B" dsh hermes-agent
NIUMA_RUNNER_TRIAL="$stage" node --test --test-name-pattern='隔离微信入站' test/hermes-local.test.mjs
```

最后一项模拟同一微信消息重投及换编号重发，使用临时 SQLite 库，校验建单数、执行次数、退回版本与首版摘要。首版和修订版 Word 写入 `$stage`，同名文件不会覆盖。普通回归 `node --test test/employee-*.test.mjs test/hermes-local.test.mjs` 不设置上述实测变量，不会调用真实模型。

## 执行范围

- 每单使用一个无外网、无宿主目录挂载的临时容器。仅提供该单资料和获准的上版文件，容器无真实模型凭据。模型请求由宿主经已选接口转发，每轮复核委派、来源、授权与设备状态。脚本和工具输出可能进入模型上下文。
- 不启用跨单记忆、外部服务、开放网络或自动对外操作。每次最多 12 轮模型请求，容器超时 420 秒。文件限 DOCX、XLSX、PPTX、Markdown 和 TXT，最多 5 个，合计 1 MiB。明确要求的文件格式缺失或校验失败时不交回成功结果。
- 交付文件按版本存储。原件由工作台按协作单、版本和文件摘要取回。文件校验和工具调用记录不能证明内容正确。采纳前请交叉核对首页、表格、处置步骤及证据。

## 离线核验

用 `NIUMA_TEST_RUNNERS="$stage" sh test/isolated.sh node --test --test-name-pattern='隔离容器读取资料' test/hermes-local.test.mjs` 验证两个引擎。只需临时目录中的运行器注册文件。使用模拟微信及模型响应，真实执行容器内的文件读取和回传，并核对消息重投后的执行次数。运行完自动清理测试数据库和一次性容器。

实际安装的镜像建议添加本地标签，避免无标签镜像清理时丢失。罗盘始终通过注册文件中的完整镜像 ID 启动。更换镜像前核对原有派工授权，原授权不会自动转给新镜像。
