# 查找替换样本

本文件供 M1-3 find.spec.ts 使用。样本词刻意不进前两块：光标默认落在文档
开头，首块是活动块（源码态），渲染态断言前先把光标移出首行。

计数样本：delta delta。

第二段再来两枚：delta delta。

## 粗体与公式

粗体样本：**boldmark**。

加粗替换样本：**omegatoken**。

公式样本：$E = mc^2$。

## 表格

| 列甲 | 列乙 |
| --- | --- |
| cellhit 在格内 | 普通格 |
| omegatoken 格 | 普通格 |

## 代码块

```ts
const codehit = 1;
const omegatoken = 2;
```

## 全词边界对

word wordly sword

## 正则材料

item-1、item-2、item-3

## 替换与光标

replaceme

omegatoken
