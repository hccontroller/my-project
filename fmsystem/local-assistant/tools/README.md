# SumatraPDF 便携版

本地助手的静默逐张打印依赖便携版 SumatraPDF。仓库中不包含该二进制文件，请自行下载并放到本目录，保持文件名为：

```
tools/SumatraPDF.exe
```

下载方式（任选其一）：

1. 从 SumatraPDF 官网下载 64 位便携版：<https://www.sumatrapdfreader.org/download-free-pdf-viewer>
2. 从官方发布页下载 `SumatraPDF-3.6.1-64.zip`，解压后把 `SumatraPDF.exe` 复制到本目录。

`进销存本地助手.spec` 和 `JXCAssistant.spec` 会把 `tools/SumatraPDF.exe` 一起打进最终 exe；也可以在程序「设置」里填写已有的 SumatraPDF.exe 所在目录来覆盖默认路径。
