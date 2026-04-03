const fs = require('fs');
const file = 'b:/VS Code/Agents/ZitBoard/assets/css/styles.css';

let content = fs.readFileSync(file, 'utf8');
content = content.replace(/grid-template-columns:\s*repeat\(2,\s*1fr\);/g, 'grid-template-columns: repeat(3, 1fr);');
fs.writeFileSync(file, content, 'utf8');
console.log('Updated CSS grid to 3 columns.');
