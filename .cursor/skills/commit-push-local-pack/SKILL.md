---
name: commit-push-local-pack
description: Commits the current Imwriter changes, pushes the branch, and builds local macOS DMG installers. Use only when the user explicitly asks to run this skill, or says 提交代码推送并且本地打包.
disable-model-invocation: true
---

# 提交代码推送并且本地打包

在用户明确要求运行本技能，或说出「提交代码推送并且本地打包」时执行。按顺序完成：提交、推送、本地打包。

## 提交

1. 并行查看 `git status`、`git diff`、`git diff --cached` 和近期 `git log`。
2. 只暂存这次要提交的相关改动。不要提交密钥、本地数据文件，也不要带上无关文件。`.github/workflows/release.yml` 除非用户点名，否则不要提交。
3. 没有可提交改动时，不要做空提交；如果已经提交过且只需推送或打包，从对应步骤继续。
4. 用 HEREDOC 写 1 到 2 句提交说明，说明为什么改。
5. 不要改 git config，不要跳过 hook，不要 amend，除非用户明确要求且满足仓库的 amend 条件。
6. 提交后再次查看 `git status`，确认提交成功。

## 推送

1. 提交成功后再推送当前分支。
2. 需要新建上游时使用 `git push -u origin HEAD`，否则使用 `git push origin HEAD`。
3. 不要 force push，不要推送到用户没有要求的分支。
4. 如果 git 或 forge CLI 认证失败，停下来告诉用户失败的命令和错误，请他们决定下一步。不要自行查找凭据。登录只指引用户使用 forge CLI 自己的登录命令，或他们自己的凭据配置。

## 本地打包

1. 推送成功后，在仓库根目录运行 `npm run dist:mac`。
2. 该命令会生成 x64 和 arm64 的 DMG，版本号以 `package.json` 为准。
3. 不要打新 tag，不要上传 GitHub Release，除非用户另外要求。
4. 打包结束后确认这些文件存在：
   - `release/Imwriter-<version>.dmg`
   - `release/Imwriter-<version>-arm64.dmg`
5. 如果本机没有可用的代码签名证书，electron-builder 会跳过签名；在结果里如实说明。

## 完成后告诉用户

- 提交说明和 commit hash
- 推送到了哪个远程分支
- 两个 DMG 的路径
- 未纳入提交的无关改动，如果有
