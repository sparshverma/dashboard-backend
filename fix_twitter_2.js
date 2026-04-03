const fs = require('fs');
const files = ['b:/VS Code/Agents/ZitBoard/login.html', 'b:/VS Code/Agents/ZitBoard/signup.html'];
const singleTwitterBtn = `
            <button class="social-btn" type="button">
              <svg style="margin-right: 8px; width: 18px; height: 18px;" viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>
              Twitter
            </button>`;

for (const file of files) {
    let content = fs.readFileSync(file, 'utf8');
    
    // Completely remove ALL Twitter buttons
    const removeTwitterRegex = /\s*<button class="social-btn" type="button">\s*<svg[^>]*>\s*<path[^>]*>.*?<\/svg>\s*Twitter\s*<\/button>/gs;
    content = content.replace(removeTwitterRegex, '');
    
    // Add exactly ONE back after Microsoft
    const msRegex = /(<button class="social-btn" type="button"[^>]*>\s*<svg[^>]*>\s*<path fill="#f35325"[^>]*\/>\s*<path fill="#81bc06"[^>]*\/>\s*<path fill="#05a6f0"[^>]*\/>\s*<path fill="#ffba08"[^>]*\/>\s*<\/svg>\s*Microsoft\s*<\/button>)/s;
    content = content.replace(msRegex, `$1${singleTwitterBtn}`);
    
    fs.writeFileSync(file, content, 'utf8');
    console.log(`Recreated single Twitter button in ${file}`);
}
