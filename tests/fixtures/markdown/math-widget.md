<!--
  M0-3 fixture：公式 widget 真渲染。
  期望：非活动块里 1 个行内 KaTeX + 1 个块级 KaTeX；
       占位注册表（已删的 createPlaceholderWidgetRegistry）产不出 .katex / .md-widget--math-* 节点，
       所以本 fixture 同时是「组合根接真 registry」的回归证据。
  注意：块级公式必须写成 $$ 独占的 fenced 形式，且与上一行留空行（与 remark-math 对齐）。
-->
# 公式渲染

行内公式 $a^2 + b^2 = c^2$ 在非活动块里应渲染成 KaTeX。

$$
\frac{a}{b}
$$
