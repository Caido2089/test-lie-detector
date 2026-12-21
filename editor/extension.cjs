const vscode=require('vscode')
exports.activate=context=>{
 const issues=vscode.languages.createDiagnosticCollection('test-lie-detector')
 context.subscriptions.push(issues,vscode.commands.registerCommand('tld.review',async()=>{
   const folder=await vscode.window.showWorkspaceFolderPick()
   if(!folder)return
   const files=await vscode.window.showOpenDialog({canSelectMany:false,filters:{Reports:['json']}})
   if(!files)return
   const report=JSON.parse(Buffer.from(await vscode.workspace.fs.readFile(files[0])).toString('utf8'))
   if(report.schema!=='test-lie-detector/1'||!Array.isArray(report.results))return vscode.window.showErrorMessage('Expected a mutation report')
   const groups=new Map()
   for(const m of report.results){
     if(m.status!=='survived'||typeof m.file!=='string'||/^(?:[\\/]|\w:)|(^|[\\/])\.\.([\\/]|$)/.test(m.file))continue
     const p=new vscode.Position(m.line-1,m.column-1)
     const d=new vscode.Diagnostic(new vscode.Range(p,p.translate(0,m.from.length)),String(m.hint),vscode.DiagnosticSeverity.Warning)
     if(!groups.has(m.file))groups.set(m.file,[])
     groups.get(m.file).push(d)
   }
   issues.clear()
   for(const [file,items] of groups)issues.set(vscode.Uri.joinPath(folder.uri,file.replaceAll('\\','/')),items)
   await vscode.commands.executeCommand('workbench.actions.view.problems')
 }))
}
