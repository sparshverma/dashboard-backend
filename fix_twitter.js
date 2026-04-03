const fs = require('fs');
const files = ['b:/VS Code/Agents/ZitBoard/login.html', 'b:/VS Code/Agents/ZitBoard/signup.html'];

for (const file of files) {
    let content = fs.readFileSync(file, 'utf8');
    
    // Find two identical consecutive twitter blocks (allowing varied whitespace)
    const twitterPattern = /<button class="social-btn" type="button">\s*<svg[^>]*>\s*<path[^>]*><\/path>\s*<\/svg>\s*Twitter\s*<\/button>/g;
    
    // Let's just do a simpler search: replace two twitter buttons with one
    // The exact string inside:
    // <button class="social-btn" type="button">
    //           <svg style="margin-right: 8px; width: 18px; height: 18px;" viewBox="0 0 24 24" fill="currentColor"><path d="..."/></svg>
    //           Twitter
    //         </button>
    // Let's replace the regex of exactly two twitter buttons with one.
    
    const doubleTwitterRegex = /(<button class="social-btn" type="button">\s*<svg[^>]*viewBox="0 0 24 24"[^>]*>\s*<path[^>]*\/>\s*<\/svg>\s*Twitter\s*<\/button>)\s*<button class="social-btn" type="button">\s*<svg[^>]*viewBox="0 0 24 24"[^>]*>\s*<path[^>]*\/>\s*<\/svg>\s*Twitter\s*<\/button>/s;
    
    if (doubleTwitterRegex.test(content)) {
        content = content.replace(doubleTwitterRegex, '$1');
        fs.writeFileSync(file, content, 'utf8');
        console.log(`Fixed double Twitter button in ${file}`);
    } else {
    console.log(`Double Twitter button not found using regex in ${file}`);
    }
}
