# 格5：导出 PDF 的公式字体与分页

本篇是 0.30.0 真机清单格 5 的专用夹具，一篇里同时放齐 **公式（行内＋块级）、表格、代码块、图表**，并且故意写得够长，导出 PDF 后会跨好几页。三件事在一篇里判：公式字体是否与正文一致（C6）、PDF 能不能出且版面正确（K2）、分页会不会把图表或代码块拦腰切断（D7）。

导出入口：顶栏菜单 → **导出** → **PDF**。导出前先看屏幕上的渲染是否正常，再对照 PDF。

---

## 1. 行内公式（跟中文混排）

正文里夹公式最考字体：中文字形来自系统中文字体，拉丁字母与数字来自正文字体，希腊字母和数学符号来自数学字体。三者若没对齐，就会出现「一行里字体忽然换掉」「符号变成方框」「上下标被切掉」。

这一句里有一个行内公式 $E = mc^2$，前面是中文，后面也是中文。再看一个带希腊字母的：角频率 $\omega = 2\pi f$。再看一个带上下标的：$a_{i,j}^{(k)}$。再看一个带分式与根号的：$\frac{1}{\sqrt{2\pi\sigma^2}}$。最后看一个行内也带 \text 的：$\text{速度} = \frac{\text{路程}}{\text{时间}}$。

**这一段要判**：上标 `2`、下标 `i,j`、上标 `(k)` 都要**完整露出来、不被行高切掉**；`ω`、`π`、`σ` 是真正的希腊字母，**不是方框、不是问号、不是空白**；行内公式的基线要跟旁边中文**在同一行上**，不能一个字高一个字低。

---

## 2. 块级公式（单独一行居中）

块级公式考的是字号与上下留白。逐条看下面五个，每个都应**居中**、**上下留白一致**、**不贴边、不被裁切**。

$$
\int_{-\infty}^{+\infty} e^{-x^2}\,\mathrm{d}x = \sqrt{\pi}
$$

$$
f(x) = \sum_{n=0}^{\infty} \frac{f^{(n)}(a)}{n!}\,(x-a)^n
$$

$$
\begin{pmatrix} a & b \\ c & d \end{pmatrix}
\begin{pmatrix} x \\ y \end{pmatrix}
=
\begin{pmatrix} ax+by \\ cx+dy \end{pmatrix}
$$

$$
\lim_{h \to 0} \frac{f(x+h) - f(x)}{h} = f'(x)
$$

$$
\text{当 } x > 0 \text{ 时，} \ln x = \int_{1}^{x} \frac{1}{t}\,\mathrm{d}t
$$

**这一段要判**：五条都渲染成公式（**不是源码、不是纯文本**）；矩阵的**括号完整包住**两行两列，没有被切成半截；求和号与积分号的上下限**在符号正上／正下**（不是被挤到右边变成普通下标）；`ln x`、`当…时` 这类 `\text` 内容是**正体中文**，不是斜体、不是方框。

---

## 3. 表格

| 函数 | 定义域 | 值域 | 单调性 | 备注 |
|---|---|---|---|---|
| $\sin x$ | $\mathbb{R}$ | $[-1, 1]$ | 不单调 | 周期 $2\pi$ |
| $\cos x$ | $\mathbb{R}$ | $[-1, 1]$ | 不单调 | 周期 $2\pi$ |
| $\tan x$ | $x \neq \frac{\pi}{2} + k\pi$ | $\mathbb{R}$ | 各区间递增 | 有垂直渐近线 |
| $e^x$ | $\mathbb{R}$ | $(0, +\infty)$ | 递增 | 反函数 $\ln x$ |
| $\ln x$ | $(0, +\infty)$ | $\mathbb{R}$ | 递增 | 只在正半轴有定义 |

**这一段要判**：表头有底色或加粗、五列**对齐整齐**、边框**四边齐全**；单元格里的行内公式（$\sin x$、$\mathbb{R}$、$\frac{\pi}{2} + k\pi$）**正常渲染**，不是源码；整表**不横向超出纸宽**、不出现半列被裁掉。

---

## 4. 代码块

```ts
// 分页检查点：这个代码块有 40 行左右，PDF 里必须整块可读。
interface RenderJob {
  readonly id: string;
  readonly source: string;
  readonly format: 'html' | 'pdf' | 'docx' | 'epub';
}

const MAX_RETRY = 3;

function describe(job: RenderJob): string {
  return `${job.id}:${job.format}`;
}

async function retry<T>(fn: () => Promise<T>, times = MAX_RETRY): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i < times; i += 1) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

// 中文注释也要正常显示，不能被截成两半或变成乱码。
const jobs: RenderJob[] = [
  { id: 'a1', source: '# 标题', format: 'pdf' },
  { id: 'a2', source: '正文 $x^2$', format: 'html' },
  { id: 'a3', source: '```mermaid```', format: 'docx' },
];

for (const job of jobs) {
  console.log(describe(job));
}
```

**这一段要判**：代码块**整块一个底色**、左侧竖线或边框完整；**中文注释可读**、不出现乱码或方框；缩进**保留**（函数体是二级缩进）；**如果这一块被分页切成两半，记下来**——那是 D7 的判红点。

---

## 5. 图表（流程图）

```mermaid
flowchart TD
  A[打开文档] --> B{正文有公式?}
  B -- 有 --> C[加载数学字体]
  B -- 没有 --> D[直接排版]
  C --> E[排版正文]
  D --> E
  E --> F{还有下一页?}
  F -- 有 --> G[分页]
  G --> E
  F -- 没有 --> H[写出 PDF]
```

**这一段要判**：图**渲染成图形**（不是源码、不是空白框）；四个判定框的文字**都在框内**、没有被框线切掉；箭头方向与连线**完整**；**整张图在同一页上**，没有被分页切成两半。

---

## 6. 图表（时序图）

```mermaid
sequenceDiagram
  participant U as 用户
  participant A as 应用
  participant R as 渲染器
  U->>A: 点「导出 PDF」
  A->>R: 提交文档 AST
  R->>R: 排版（公式／表格／代码／图表）
  R-->>A: 返回页面列表
  A-->>U: 保存对话框
```

**这一段要判**：参与者四条竖线、五条消息**都在**；消息文字**在箭头之上**、不被箭头压住；**整张图不被分页切断**。

---

## 7. 分页探针（故意写长，把内容推过页边界）

下面三段是为把后面那块大代码推到页面边界附近而写的填充段落。三段的文字内容都一样，只是标了 A／B／C，方便你在 PDF 里说「切在探针 B 附近」。

**分页探针 A**：这一段的作用不是给你看内容，而是把版面往下推。真正的判定在第 1～6 节和图、表、代码块上；段落本身只要**字不重叠、行距均匀、左右边距一致**就算过。如果你在 PDF 里发现某一段的最后一行被页边裁掉半个字，那是分页复现，记下来。

**分页探针 B**：这一段紧接在上面那段之后，作用相同。判 PDF 的时候不用逐字读，扫一眼即可：行距是否一致、中文有没有被拆成两行却挤在同一行里、标点有没有跑到行首（正常中文排版不该让句号、逗号出现在行首）。

**分页探针 C**：这是最后一段填充。到这里为止，本篇应当已经跨过至少一处页面边界（A4、默认字号下一般三到四页）。下面的长代码块就压在边界附近，正好用来判「代码块会不会被拦腰切断」。

---

## 8. 边界上的长代码块（D7 主判点）

```python
# 这一段故意写长，落在页边附近，用来判「分页不切断代码块」。
def paginate(lines, per_page):
    pages = []
    current = []
    for line in lines:
        if len(current) == per_page:
            pages.append(current)
            current = []
        current.append(line)
    if current:
        pages.append(current)
    return pages


def summarize(lines):
    total = len(lines)
    blank = sum(1 for line in lines if not line.strip())
    code = sum(1 for line in lines if line.startswith('    '))
    return {
        'total': total,
        'blank': blank,
        'indented': code,
    }


SAMPLE = [
    '# 标题',
    '',
    '正文里夹一个行内公式 $a^2 + b^2 = c^2$。',
    '',
    '| 列一 | 列二 |',
    '| --- | --- |',
    '| 1 | 2 |',
    '',
    '```mermaid',
    'flowchart LR',
    '  A --> B',
    '```',
    '',
    '结尾一段。',
]


if __name__ == '__main__':
    for page in paginate(SAMPLE, 8):
        print('---- 新页 ----')
        for line in page:
            print(line)
    print(summarize(SAMPLE))
```

**这一段要判**：如果这个代码块**跨页**，整块必须**同一底色延续到下一页**，不能出现「上半页有底色、下半页白底」的断裂，也不能出现「一半被裁掉」；如果它**整块落在同一页**，也照实记「未跨页」。两种都算正常，**只有「被切断且下半截消失」才判红**。

---

## 9. 收尾：屏幕渲染对照

回到编辑器里再看一遍本篇：

- [ ] 公式全部渲染（行内不出现 `$…$` 源码，块级不出现 `$$`）；
- [ ] 两张 Mermaid 图都成图；
- [ ] 表格、代码块版面正常。

屏幕渲染正常、导出 PDF 不对 → D7／C6 判红并写清是哪一节；两边都不对 → 记一笔渲染问题，同时报给我们在容器侧复现。

**本夹具不判**：字体具体是哪个字族（不同 Windows 版本装的中文字体不同，只判「看起来与正文一体、没有方框和回退字形」）。
