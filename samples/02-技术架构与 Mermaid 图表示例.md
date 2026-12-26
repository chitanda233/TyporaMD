# 技术架构与 Mermaid 图表示例

本文档展示 **TyporaMD** 对复杂技术文档、时序图、状态图与多语言代码块的阅读渲染效果。

## 1. 微服务请求调用时序图

```mermaid
sequenceDiagram
    participant Client as 客户端应用
    participant Gateway as API 网关
    participant Auth as 鉴权中心
    participant Core as 核心业务服务

    Client->>Gateway: POST /api/v1/documents (Bearer Token)
    Gateway->>Auth: 校验 JWT 签名与权限作用域
    Auth-->>Gateway: 200 OK (UserContext)
    Gateway->>Core: 转发读写请求
    Core-->>Gateway: 返回 Markdown AST 数据
    Gateway-->>Client: 200 OK (JSON 响应)
```

## 2. 文档生命周期状态图

```mermaid
stateDiagram-v2
    [*] --> 已加载: 打开本地文件
    已加载 --> 编辑中: 输入内容 / 修改格式
    编辑中 --> 已保存: Ctrl + S 保存磁盘
    已保存 --> 编辑中: 继续编辑
    已保存 --> 导出产物: 导出 PDF / HTML
    导出产物 --> [*]
```

## 3. 多语言代码语法高亮

### Python 异步任务池示例

```python
import asyncio
from pathlib import Path

async def scan_markdown_files(root: Path) -> list[Path]:
    files = [p for p in root.rglob("*.md") if "node_modules" not in p.parts]
    await asyncio.sleep(0.01)
    return sorted(files)
```

### SQL 查询分析示例

```sql
SELECT
    doc_category,
    COUNT(*) AS total_docs,
    ROUND(AVG(word_count), 0) AS avg_words
FROM knowledge_base
WHERE is_archived = FALSE
GROUP BY doc_category
ORDER BY total_docs DESC;
```

> [!IMPORTANT]
> 当你在顶部 **「主题(T)」** 菜单中切换到 **Night** 或 **One Dark** 暗黑主题时，Mermaid 图表与代码高亮配色也会自动同步为深色高对比模式！
