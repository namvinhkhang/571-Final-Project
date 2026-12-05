from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
from xml.sax.saxutils import escape

from report_content import pages

def paragraph(kind, value):
    sizes = {'title': 30, 'sub': 22, 'heading': 23, 'body': 22}
    bold = '<w:b/>' if kind in ('title', 'heading') else ''
    after = 120 if kind == 'title' else 90
    return f'<w:p><w:pPr><w:spacing w:after="{after}" w:line="250" w:lineRule="auto"/>' + ('<w:keepNext/>' if kind != 'body' else '') + f'</w:pPr><w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/>{bold}<w:sz w:val="{sizes[kind]}"/></w:rPr><w:t xml:space="preserve">{escape(value)}</w:t></w:r></w:p>'

body = ''
for i, page in enumerate(pages):
    if i:
        body += '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'
    body += ''.join(paragraph(kind, value) for kind, value in page)
body += '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="900" w:right="1080" w:bottom="900" w:left="1080" w:header="360" w:footer="360"/></w:sectPr>'
document = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + body + '</w:body></w:document>'
target = Path(__file__).with_name('Food_Recall_Watch_User_Evaluation.docx')
with ZipFile(target, 'w', ZIP_DEFLATED) as z:
    z.writestr('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
    z.writestr('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
    z.writestr('word/document.xml', document)
print(target)
print('Words per planned page:', [sum(len(text.split()) for _, text in page) for page in pages])
