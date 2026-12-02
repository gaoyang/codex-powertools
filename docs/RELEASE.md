# 发布 Powertools 更新

更新器读取 gaoyang/codex-powertools 的最新稳定 GitHub Release。首个版本可以使用当前 package.json 中的 0.1.0。后续每次发布都使用新的三段式版本号，标签为 `v<version>`。

## 首次发布

在仓库外生成并备份 Ed25519 签名私钥。将公钥作为仓库根目录的 `release.pub` 提交到默认分支，并包含在首个发布标签中。例如，在仓库根目录运行以下命令，私钥路径应是尚未使用的文件名。

```sh
openssl genpkey -algorithm ED25519 -out ~/powertools-release-private.pem
openssl pkey -in ~/powertools-release-private.pem -pubout -out release.pub
```

源码安装会复制该公钥。首次发布前安装的用户会在发现首份清单时，从项目默认分支通过 HTTPS 读取公钥，验签通过后将其固定在本地。后续发布使用同一把私钥。

## 每次发布

1. 更新 package.json 的 version，运行 `npm test`。用独立的测试配置验收正在生成的回复、输入草稿和多窗口重新挂载。
2. 在待发布的源码上运行打包命令。

   ```sh
   npm run release:pack -- --key ~/powertools-release-private.pem --notes "本版更新说明"
   ```

   默认 `--activation reload` 只切换 Powertools。确实需要重新启动 Codex 时指定 `--activation restart` 并在说明中写明原因。可通过 `--min-node 22.15.0` 指定更高的最低 Node.js 版本。
3. 在 GitHub 上创建对应标签的草稿 Release，上传 `dist/release.json` 和 `dist/powertools.json`，确认附件完整后发布为最新稳定版本。前者包含签名、包大小与 SHA-256，后者包含运行文件。打包命令只生成本地文件。
4. 从已安装的上一版本打开「设置 → 软件更新」，确认检查、下载、应用和新版本号。

固定启动器读取 boot.json，在切换前记录上一版，验证新版挂载后提交。新版本须保持启动器协议 v1，即导出 desktop/managed.mjs 的 start 方法，报告等待、挂载中和已挂载状态。需要更换启动器协议或固定公钥时，使用新源码重新运行 setup。卸载会删除独立运行目录，保留源码和日志。
