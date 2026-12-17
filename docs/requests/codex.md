## Round 2 · D1 批改输入的可选字段

策划书要求 gradeWriting 收到 reference 后给出宽松参考，但公开导出的 GradeWritingInput 位于 src/lib/english.ts，新增字段未在第 1 节预批清单内。申请只加 reference?: string，表示文章参考译法。批准前不改公开输入类型。当前可由调用方把包含 reference 的变量传给 gradeWriting，运行时按策划书处理，批改结果不增加字段。
