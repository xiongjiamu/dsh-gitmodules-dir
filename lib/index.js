// dsh-gitmodules-dir 插件:注册内置技能 git-partial-submodule + 工具
// git_partial_submodule(包装包内 vendored 的 git-partial-submodule.py)+
// 启动时对 python3 / git 的就绪探测。
//
// 函数插件必须用具名导出(name / inject / apply),不要 default export,
// 否则 Cordis Loader 会丢弃 inject(见 deepseek-harness packages/AGENTS.md)。
// 本模块只用 Node 内置模块,不依赖 @deepseek-ai/* 运行时包,因此 bundle 在任意
// profile 里都能被 Loader 直接解析(dsh-atomgit 同款约束)。

import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const name = 'dsh-gitmodules-dir'
export const inject = ['skills', 'tools']

/** 包内 vendored 的 git-partial-submodule.py(git-partial-submodule 上游,Apache-2.0,固定 commit)。 */
const scriptPath = fileURLToPath(new URL('../bin/git-partial-submodule.py', import.meta.url))

const skillsDir = fileURLToPath(new URL('../skills/', import.meta.url))

/** 极简 frontmatter 解析,只取 name 和 description(均为单行标量)。 */
function loadSkill(skillName) {
  const markdown = readFileSync(`${skillsDir}${skillName}/SKILL.md`, 'utf8')
  const raw = /^---\n([\s\S]*?)\n---/.exec(markdown)?.[1] ?? ''
  const meta = {}
  for (const line of raw.split('\n')) {
    const colon = line.indexOf(':')
    if (colon <= 0) continue
    const key = line.slice(0, colon).trim()
    if (key === 'name' || key === 'description') meta[key] = line.slice(colon + 1).trim()
  }
  return {
    name: meta.name ?? skillName,
    description: meta.description ?? skillName,
    content: markdown,
    // 来源桶 + 资源指引;让模型按需读取 references/git-commands.md,而不是一次性全部加载。
    source: 'runtime',
    resourceBase: { kind: 'directory', path: `${skillsDir}${skillName}` },
  }
}

/**
 * 以 python3 运行 vendored 脚本,收集 stdout/stderr,并把调用方取消信号转发给子进程。
 * @param args - 传给脚本的命令行参数(operation + flags + 位置参数)。
 * @param cwd - 子进程工作目录(超项目的 git work tree)。
 * @param signal - 调用方取消信号;中止时 SIGTERM 子进程。
 * @returns 退出码与输出;非零退出码也正常返回,由模型读取 stderr 判断失败。
 */
function runScript(args, cwd, signal) {
  return new Promise((resolve, reject) => {
    const child = spawn('python3', [scriptPath, ...args], { cwd, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk) => { stdout += chunk })
    child.stderr.on('data', (chunk) => { stderr += chunk })
    const onAbort = () => child.kill('SIGTERM')
    if (signal?.aborted) onAbort()
    else signal?.addEventListener('abort', onAbort, { once: true })
    child.on('error', (error) => {
      signal?.removeEventListener('abort', onAbort)
      reject(error)
    })
    child.on('close', (code) => {
      signal?.removeEventListener('abort', onAbort)
      resolve({ exitCode: code, stdout, stderr })
    })
  })
}

/** 模型面工具描述:只含任务相关概念,不含实现词汇。 */
const TOOL_DESCRIPTION =
  'Run one git-partial-submodule operation (add, clone, save-sparse, restore-sparse) on a repository, '
  + 'using the vendored git-partial-submodule script (blobless partial clones + sparse checkout for '
  + 'submodules). Use it when the user wants to add a submodule without downloading its full history, '
  + 'initialize partial submodules after cloning a superproject, or save/restore sparse-checkout '
  + 'patterns stored in `.gitmodules`. Requires git >= 2.27 and python3 >= 3.8. A non-zero exit code '
  + 'is returned in the result (with stderr) rather than thrown.'

/** git_partial_submodule 工具定义(手工构造 ToolDefinition,避免运行时依赖 dsh-tools)。 */
const toolDefinition = {
  name: 'git_partial_submodule',
  description: TOOL_DESCRIPTION,
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['operation'],
    properties: {
      operation: {
        type: 'string',
        enum: ['add', 'clone', 'save-sparse', 'restore-sparse'],
        description: 'Which git-partial-submodule operation to run.',
      },
      repository: {
        type: 'string',
        description: 'For add: URL of the repository to add as a submodule.',
      },
      path: {
        type: 'string',
        description: 'For add: directory where the submodule will be checked out.',
      },
      branch: {
        type: 'string',
        description: 'For add: branch in the submodule repository to check out (-b).',
      },
      name: {
        type: 'string',
        description: 'For add: logical name for the submodule (--name).',
      },
      sparse: {
        type: 'boolean',
        description: 'For add: enable sparse checkout in the new submodule with the default pattern set `/* !/*/`.',
      },
      paths: {
        type: 'array',
        items: { type: 'string' },
        description: 'For clone/save-sparse/restore-sparse: submodule path(s) to operate on; omit to operate on all submodules.',
      },
      cwd: {
        type: 'string',
        description: 'Working directory of the superproject (a git work tree for add/clone). Defaults to the session working directory.',
      },
    },
  },
  output: {
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['exitCode', 'stdout', 'stderr'],
      properties: {
        exitCode: { type: 'integer', description: 'Exit code of the git-partial-submodule invocation (0 = success).' },
        stdout: { type: 'string', description: 'Standard output of the invocation.' },
        stderr: { type: 'string', description: 'Standard error of the invocation (empty on success).' },
      },
    },
    render(args, value) {
      const operation = args?.operation ?? 'git_partial_submodule'
      const summary = value.exitCode === 0 ? 'succeeded' : `failed with exit code ${value.exitCode}`
      const lines = [`git-partial-submodule ${operation} ${summary}`]
      if (value.stdout.trim()) lines.push('--- stdout ---\n' + value.stdout.trimEnd())
      if (value.stderr.trim()) lines.push('--- stderr ---\n' + value.stderr.trimEnd())
      return [{ type: 'text', text: lines.join('\n') }]
    },
  },
  /** 构造命令行并执行;add 操作的位置参数与可选 flag 在 execute 里拼装。 */
  async execute(args, exec) {
    const { operation, repository, path, branch, name: submoduleName, sparse, paths, cwd } = args
    if (operation === 'add') {
      if (typeof repository !== 'string' || repository.length === 0) {
        throw new Error('git_partial_submodule add requires `repository`')
      }
      if (typeof path !== 'string' || path.length === 0) {
        throw new Error('git_partial_submodule add requires `path`')
      }
    }
    const argv = [operation]
    if (operation === 'add') {
      if (branch !== undefined) argv.push('-b', branch)
      if (submoduleName !== undefined) argv.push('--name', submoduleName)
      if (sparse === true) argv.push('--sparse')
      argv.push(repository, path)
    } else {
      for (const item of paths ?? []) argv.push(item)
    }
    // 显式 cwd 优先,其次会话工作目录;两者都没有时拒绝而不是回退到进程
    // cwd —— 进程 cwd 可能是 dsh 安装/工作目录本身,误跑会把 submodule 加进错误的仓库。
    const workdir = cwd ?? exec.agent?.session?.header?.cwd
    if (!workdir) {
      throw new Error('git_partial_submodule requires `cwd` (the superproject work tree) when no session working directory is available')
    }
    let result
    try {
      result = await runScript(argv, workdir, exec.signal)
    } catch (error) {
      if (error.code === 'ENOENT') {
        throw new Error('python3 was not found on PATH; git-partial-submodule requires python3 >= 3.8')
      }
      throw error
    }
    return result
  },
  presentCall(args) {
    if (!args) return undefined // 重放时参数可能缺失:回退到通用卡片。
    const parts = [args.operation]
    if (args.branch !== undefined) parts.push('-b', args.branch)
    if (args.name !== undefined) parts.push('--name', args.name)
    if (args.sparse === true) parts.push('--sparse')
    if (args.repository !== undefined) parts.push(args.repository)
    if (args.path !== undefined) parts.push(args.path)
    for (const item of args.paths ?? []) parts.push(item)
    return {
      card: 'terminal',
      title: `git-partial-submodule ${parts.join(' ')}`,
      description: 'Run a git-partial-submodule operation',
      cwd: args.cwd,
    }
  },
}

/**
 * 启动时就绪探测:只告警不阻塞,技能与工具缺失依赖时由调用方得到明确错误。
 * @param ctx - registrant context,提供 logger。
 */
function probeDependencies(ctx) {
  for (const [binary, minimum] of [['python3', '3.8'], ['git', '2.27']]) {
    const probe = spawnSync(binary, ['--version'], { stdio: 'ignore' })
    if (probe.error || probe.status !== 0) {
      ctx.logger.warn(
        `[dsh-gitmodules-dir] ${binary} not found on PATH; git-partial-submodule requires ${binary} >= ${minimum}.`,
      )
    }
  }
  if (!existsSync(scriptPath)) {
    ctx.logger.warn(`[dsh-gitmodules-dir] vendored script missing at ${scriptPath}; run \`npm run sync-script\`.`)
  }
}

export function apply(ctx) {
  ctx.effect(() => {
    const dispose = ctx.skills.register(loadSkill('git-partial-submodule'))
    ctx.logger.info('[dsh-gitmodules-dir] registered skill git-partial-submodule')
    return () => dispose()
  })

  ctx.effect(() => {
    const dispose = ctx.tools.register(toolDefinition)
    ctx.logger.info('[dsh-gitmodules-dir] registered tool git_partial_submodule')
    return () => dispose()
  })

  probeDependencies(ctx)
}
