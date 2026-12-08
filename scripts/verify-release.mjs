/**
 * Open-source release & documentation hygiene gate (pnpm verify:release).
 *
 * Checks:
 *   1. Required open-source community, legal, and template files
 *   2. Bilingual README (README.md / README_EN.md) isomorphism, length restraint (150–220 lines),
 *      badge restraint (<=4 flat-square badges), local-only preview media, and zero broken relative links
 *   3. PNG metadata hygiene under docs/assets/ (forbids tEXt, zTXt, iTXt, eXIf, tIME chunks)
 *   4. Tracked-file secret, credential, and personal local-path hygiene scan
 *   5. Placeholder-only cleanliness of .env.example
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const REQUIRED_FILES = [
  'README.md',
  'README_EN.md',
  'LICENSE',
  'NOTICE',
  'THIRD_PARTY_NOTICES.md',
  'SECURITY.md',
  'CONTRIBUTING.md',
  'CODE_OF_CONDUCT.md',
  'CHANGELOG.md',
  'ROADMAP.md',
  '.env.example',
  '.github/PULL_REQUEST_TEMPLATE.md',
  '.github/ISSUE_TEMPLATE/01-bug-report.yml',
  '.github/ISSUE_TEMPLATE/02-feature-request.yml',
  '.github/ISSUE_TEMPLATE/03-question.yml',
]

const FORBIDDEN_PNG_CHUNKS = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME'])
const PNG_SIGNATURE_HEX = '89504e470d0a1a0a'

const FORBIDDEN_TRACKED_FILE_PATTERNS = [
  /(?:^|\/)\.env(?:\..+)?$/i,
  /(?:^|\/)wechat\.json$/i,
  /\.sqlite(?:-wal|-shm)?$/i,
  /\.(?:pem|key|p12|pfx)$/i,
]

const ALLOWED_ENV_TEMPLATES = new Set(['.env.example'])

const TEXT_EXTENSIONS = new Set([
  '.md',
  '.txt',
  '.json',
  '.yml',
  '.yaml',
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.svg',
  '.example',
  '.sh',
])

const SECRET_AND_LEAK_RULES = [
  { name: 'OpenAI/DeepSeek-style secret key', pattern: /\bsk-[A-Za-z0-9]{20,}\b/ },
  { name: 'GitHub classic token', pattern: /\bghp_[A-Za-z0-9]{30,}\b/ },
  { name: 'GitHub fine-grained token', pattern: /\bgithub_pat_[A-Za-z0-9_]{30,}\b/ },
  { name: 'AWS access key id', pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'Private key PEM block', pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  {
    name: 'Personal macOS home path',
    pattern: /(?:^|[\s"'`(])\/Users\/(?!<|your|demo|user|example|alice|bob)[A-Za-z0-9._-]{2,}\//i,
  },
  {
    name: 'Personal Windows home path',
    pattern: /(?:^|[\s"'`(])[A-Za-z]:\\Users\\(?!<|your|demo|user|example|alice|bob)[A-Za-z0-9._-]{2,}\\/i,
  },
  {
    name: 'Local agent internal directory path',
    pattern: /\.gemini[\\/](?:antigravity|config)[\\/]/i,
  },
]

const SKIP_SCAN_PREFIXES = ['docs/history/', 'packages/fintax-core/']
const SKIP_SCAN_FILES = new Set(['pnpm-lock.yaml', 'scripts/verify-release.mjs'])

function readUtf8(relPath) {
  return readFileSync(join(ROOT_DIR, relPath), 'utf8')
}

function getLineCount(text) {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\n$/, '')
  return normalized.length === 0 ? 0 : normalized.split('\n').length
}

function extractSections(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const h2 = []
  let inFence = false
  for (const line of lines) {
    if (/^```/.test(line.trim())) {
      inFence = !inFence
      continue
    }
    if (!inFence && /^##\s+/.test(line)) {
      h2.push(line.replace(/^##\s+/, '').trim())
    }
  }
  return h2
}

function extractAnchors(text) {
  return [...text.matchAll(/<a\s+id="([^"]+)"\s*><\/a>/g)].map((m) => m[1])
}

function extractLocalImages(text) {
  const srcs = []
  for (const m of text.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/gi)) {
    srcs.push(m[1])
  }
  for (const m of text.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)) {
    if (!/^https?:\/\//i.test(m[1])) {
      srcs.push(m[1])
    }
  }
  return srcs
}

function extractShieldBadges(text) {
  return [...text.matchAll(/!\[[^\]]*\]\((https:\/\/img\.shields\.io\/[^)]+)\)/g)].map((m) => m[1])
}

function extractRelativeLinks(text) {
  const links = []
  for (const m of text.matchAll(/(?<!!)\[[^\]]+\]\(([^)\s]+)\)/g)) {
    const href = m[1]
    if (/^(?:https?:|mailto:)/i.test(href)) continue
    links.push(href)
  }
  return links
}

function listTrackedFiles() {
  try {
    const raw = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT_DIR, encoding: 'utf8' })
    return raw
      .split('\0')
      .map((item) => item.trim())
      .filter(Boolean)
  } catch {
    const results = []
    const walk = (dir) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === 'dist' || entry.name === 'lib') {
          continue
        }
        const abs = join(dir, entry.name)
        if (entry.isDirectory()) walk(abs)
        else results.push(relative(ROOT_DIR, abs).replace(/\\/g, '/'))
      }
    }
    walk(ROOT_DIR)
    return results
  }
}

function inspectPngMetadata(absPath) {
  const buf = readFileSync(absPath)
  if (buf.length < 8 || buf.subarray(0, 8).toString('hex') !== PNG_SIGNATURE_HEX) {
    return { validPng: false, forbiddenChunks: [], allChunks: [] }
  }
  const allChunks = []
  const forbiddenChunks = []
  let offset = 8
  while (offset + 8 <= buf.length) {
    const len = buf.readUInt32BE(offset)
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii')
    allChunks.push(type)
    if (FORBIDDEN_PNG_CHUNKS.has(type)) forbiddenChunks.push(type)
    offset += 12 + len
    if (type === 'IEND') break
  }
  return { validPng: true, forbiddenChunks, allChunks }
}

export function runReleaseVerification() {
  const errors = []
  const checks = []

  // 1. Required community & open-source files
  const missingFiles = REQUIRED_FILES.filter((f) => !existsSync(join(ROOT_DIR, f)))
  checks.push({
    name: 'required-community-files',
    ok: missingFiles.length === 0,
    detail: missingFiles.length === 0 ? `${REQUIRED_FILES.length} required files present` : `Missing: ${missingFiles.join(', ')}`,
  })
  for (const f of missingFiles) {
    errors.push(`Missing required open-source file: ${f}`)
  }

  // 2. Bilingual README isomorphism, length restraint & link integrity
  const readmeIssues = []
  if (existsSync(join(ROOT_DIR, 'README.md')) && existsSync(join(ROOT_DIR, 'README_EN.md'))) {
    const zh = readUtf8('README.md')
    const en = readUtf8('README_EN.md')
    const zhLines = getLineCount(zh)
    const enLines = getLineCount(en)

    if (zhLines < 150 || zhLines > 220) {
      readmeIssues.push(`README.md line count ${zhLines} is outside the 150–220 restraint range`)
    }
    if (enLines < 150 || enLines > 220) {
      readmeIssues.push(`README_EN.md line count ${enLines} is outside the 150–220 restraint range`)
    }

    if (!zh.includes('(README_EN.md)')) {
      readmeIssues.push('README.md is missing language link to README_EN.md')
    }
    if (!en.includes('(README.md)')) {
      readmeIssues.push('README_EN.md is missing language link to README.md')
    }

    const zhH2 = extractSections(zh)
    const enH2 = extractSections(en)
    if (zhH2.length !== enH2.length) {
      readmeIssues.push(`Section count mismatch: README.md has ${zhH2.length} H2 sections vs README_EN.md ${enH2.length}`)
    }

    const zhAnchors = extractAnchors(zh)
    const enAnchors = extractAnchors(en)
    if (zhAnchors.join(',') !== enAnchors.join(',')) {
      readmeIssues.push(`Anchor mismatch: README.md=[${zhAnchors.join(',')}] vs README_EN.md=[${enAnchors.join(',')}]`)
    }

    const zhImgs = extractLocalImages(zh)
    const enImgs = extractLocalImages(en)
    if (zhImgs.join(',') !== enImgs.join(',')) {
      readmeIssues.push(`Local image mismatch: README.md=[${zhImgs.join(',')}] vs README_EN.md=[${enImgs.join(',')}]`)
    }
    for (const img of new Set([...zhImgs, ...enImgs])) {
      if (/^https?:\/\//i.test(img)) {
        readmeIssues.push(`README visual asset must use a local relative path, not external URL: ${img}`)
      } else if (!existsSync(join(ROOT_DIR, img))) {
        readmeIssues.push(`Broken README image path: ${img}`)
      }
    }

    for (const [label, content] of [
      ['README.md', zh],
      ['README_EN.md', en],
    ]) {
      const badges = extractShieldBadges(content)
      if (badges.length === 0 || badges.length > 4) {
        readmeIssues.push(`${label} should contain 1–4 concise badges (found ${badges.length})`)
      }
      for (const b of badges) {
        if (!b.includes('style=flat-square')) {
          readmeIssues.push(`${label} badge does not use flat-square style: ${b}`)
        }
      }
      const mermaidCount = (content.match(/```mermaid/g) ?? []).length
      if (mermaidCount < 1) {
        readmeIssues.push(`${label} is missing a GitHub-native Mermaid architecture diagram`)
      }
      const anchors = new Set(extractAnchors(content))
      for (const href of extractRelativeLinks(content)) {
        const [targetPath, fragment] = href.split('#')
        if (!targetPath) {
          if (fragment && !anchors.has(fragment)) {
            readmeIssues.push(`${label} contains broken same-file anchor: #${fragment}`)
          }
          continue
        }
        const resolved = resolve(ROOT_DIR, targetPath)
        if (!existsSync(resolved)) {
          readmeIssues.push(`${label} contains broken relative link: ${href}`)
        }
      }
    }

    checks.push({
      name: 'bilingual-readme-isomorphism',
      ok: readmeIssues.length === 0,
      detail:
        readmeIssues.length === 0
          ? `README.md (${zhLines}L) & README_EN.md (${enLines}L), ${zhH2.length} matched sections, ${zhImgs.length} local visuals`
          : `${readmeIssues.length} issue(s)`,
    })
    errors.push(...readmeIssues)
  }

  // 3. PNG metadata hygiene under docs/assets/
  const pngIssues = []
  const assetsDir = join(ROOT_DIR, 'docs/assets')
  let checkedPngCount = 0
  if (existsSync(assetsDir)) {
    for (const entry of readdirSync(assetsDir)) {
      if (extname(entry).toLowerCase() !== '.png') continue
      checkedPngCount += 1
      const rel = `docs/assets/${entry}`
      const result = inspectPngMetadata(join(assetsDir, entry))
      if (!result.validPng) {
        pngIssues.push(`${rel} is not a valid PNG file`)
      } else if (result.forbiddenChunks.length > 0) {
        pngIssues.push(`${rel} contains forbidden PNG metadata chunks: ${result.forbiddenChunks.join(', ')}`)
      }
    }
  }
  checks.push({
    name: 'png-metadata-hygiene',
    ok: pngIssues.length === 0 && checkedPngCount > 0,
    detail:
      checkedPngCount === 0
        ? 'No PNG preview assets found in docs/assets/'
        : pngIssues.length === 0
          ? `${checkedPngCount} PNG asset(s) verified metadata-free`
          : `${pngIssues.length} metadata issue(s)`,
  })
  if (checkedPngCount === 0) errors.push('Expected at least one metadata-stripped PNG screenshot in docs/assets/')
  errors.push(...pngIssues)

  // 4. Tracked files, secrets & personal-path hygiene scan
  const leakIssues = []
  const trackedFiles = listTrackedFiles()
  const extraUnstagedChecks = ['README.md', 'README_EN.md', 'THIRD_PARTY_NOTICES.md', '.env.example']
  const scanSet = new Set([...trackedFiles, ...extraUnstagedChecks.filter((f) => existsSync(join(ROOT_DIR, f)))])

  for (const relPath of scanSet) {
    if (!ALLOWED_ENV_TEMPLATES.has(relPath)) {
      for (const pat of FORBIDDEN_TRACKED_FILE_PATTERNS) {
        if (pat.test(relPath)) {
          leakIssues.push(`Forbidden private/runtime file tracked in git: ${relPath}`)
        }
      }
    }

    if (SKIP_SCAN_FILES.has(relPath) || SKIP_SCAN_PREFIXES.some((p) => relPath.startsWith(p))) {
      continue
    }
    const ext = extname(relPath).toLowerCase()
    if (!TEXT_EXTENSIONS.has(ext) && relPath !== '.env.example') continue
    const abs = join(ROOT_DIR, relPath)
    if (!existsSync(abs) || statSync(abs).size > 512 * 1024) continue

    const content = readFileSync(abs, 'utf8')
    const lines = content.replace(/\r\n/g, '\n').split('\n')
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]
      for (const rule of SECRET_AND_LEAK_RULES) {
        if (rule.pattern.test(line)) {
          leakIssues.push(`${relPath}:${i + 1} matched forbidden pattern (${rule.name})`)
        }
      }
    }
  }

  checks.push({
    name: 'secret-and-personal-path-hygiene',
    ok: leakIssues.length === 0,
    detail: leakIssues.length === 0 ? `Scanned ${scanSet.size} files with 0 leaks` : `${leakIssues.length} finding(s)`,
  })
  errors.push(...leakIssues)

  return { ok: errors.length === 0, checks, errors }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const wantJson = process.argv.includes('--json')
  const result = runReleaseVerification()
  if (wantJson) {
    console.log(JSON.stringify(result, null, 2))
  } else {
    for (const check of result.checks) {
      console.log(`${check.ok ? '[PASS]' : '[FAIL]'} ${check.name} — ${check.detail}`)
    }
    if (result.errors.length > 0) {
      console.error('\nRelease hygiene failures:')
      for (const err of result.errors) {
        console.error(`  - ${err}`)
      }
    }
  }
  process.exit(result.ok ? 0 : 1)
}
