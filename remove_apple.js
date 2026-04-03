const fs = require('fs');
const path = require('path');
const dir = path.join('b:\\', 'VS Code', 'Agents', 'ZitBoard');

['login.html', 'signup.html'].forEach(file => {
    let p = path.join(dir, file);
    if (!fs.existsSync(p)) return;
    let content = fs.readFileSync(p, 'utf8');

    // Matches the entire Apple button block
    const regex = /\s*<button class="social-btn" type="button"(?:\s+aria-label="[^"]*")?>\s*<svg[^>]*viewBox="0 0 384 512"[^>]*>[\s\S]*?<\/svg>\s*Apple\s*<\/button>/g;
    
    if(regex.test(content)) {
        content = content.replace(regex, '');
        fs.writeFileSync(p, content, 'utf8');
        console.log("Removed Apple button from", file);
    } else {
        console.log("Apple button not found in", file);
    }
});

let cssPath = path.join(dir, 'assets', 'css', 'styles.css');
if (fs.existsSync(cssPath)) {
    let css = fs.readFileSync(cssPath, 'utf8');
    css = css.replace(/grid-template-columns:\s*repeat\(3,\s*1fr\);/g, 'grid-template-columns: repeat(2, 1fr);');
    fs.writeFileSync(cssPath, css, 'utf8');
    console.log("Updated CSS back to 2 columns for .social-btns");
}
