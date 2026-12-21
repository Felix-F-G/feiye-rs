/**
 * 产品名的**显示面单源**（M1-291／1.9.2）。
 *
 * 三层名字不许混（`AGENTS.md` §硬规则，锋哥 2026-12-06 北京 18:53 拍板）：
 * - 显示名（本文件）＝中文「扉页」：窗口标题、关于页、菜单、设置页脚、自检行、关窗框、
 *   快捷方式名、安装器界面、文件关联描述、导出 HTML 的 `generator`；
 * - ASCII 名 `Feiye`：exe／卸载器文件名、安装目录默认值、setup 与 test-docs 产物名、PE 属性面；
 * - 不动标识 `HEHYMD`：appId、注册表键、ProgID、平台数据目录下的 `HEHYMD`
 *   （Windows `%APPDATA%\HEHYMD`／macOS `~/Library/Application Support/HEHYMD`）、内部包名与测试桥。
 *
 * 为什么放 `shared/`：main 与 renderer 都要这个名字（`app.setName`／窗口标题／关于页／自检行），
 * 组件与主进程各写一份字面量就会出现「关于页叫扉页、任务栏还叫旧名」的两处真相。
 * **本文件只放显示名**：数据目录名留在 `main/user-data-migration.ts` 的 `USER_DATA_DIR_NAME`，
 * 两个常量刻意分开——合成一个就又把「改名」与「搬数据目录」绑在一起（本版第一红线）。
 */
export const PRODUCT_DISPLAY_NAME = '扉页'
