const fs = require('fs');
const path = require('path');
const dir = path.join('b:\\', 'VS Code', 'Agents', 'ZitBoard');

const microsoftBtn = 
            <button class="social-btn" type="button" aria-label="Continue with Microsoft">
              <svg style="margin-right: 8px; width: 18px; height: 18px;" viewBox="0 0 21 21"><path fill="#f35325" d="M1 1h9v9H1z"/><path fill="#81bc06" d="M11 1h9v9h-9z"/><path fill="#05a6f0" d="M1 11h9v9H1z"/><path fill="#ffba08" d="M11 11h9v9h-9z"/></svg>
              Microsoft
            </button>;

['login.html', 'signup.html'].forEach(file => {
    let p = path.join(dir, file);
    if (!fs.existsSync(p)) return;
    let content = fs.readFileSync(p, 'utf8');
    
    // Split and inject
    let toFind = '</svg> Apple';
    if (content.includes(toFind)) {
        let parts = content.split(/(\s*<button class="social-btn"[^>]*>\s*<svg[^>]*>\s*<path[^>]*>\s*<\/svg>\s*Apple\s*<\/button>)/s);
        if (parts.length > 1) {
             console.log("Replacing Apple button in", file);
             content = parts[0] + microsoftBtn + parts[1] + parts[2];
             fs.writeFileSync(p, content, 'utf8');
        } else {
             console.log("Regex logic failed for", file); 
        }
    } else {
        console.log("Could not find Apple button in", file);
    }
});
