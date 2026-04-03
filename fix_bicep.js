const fs = require('fs');

// main.bicep
let mainFile = 'b:/VS Code/Agents/infra/main.bicep';
let mainContent = fs.readFileSync(mainFile, 'utf8');

const mainParamsToAdd = `
@secure()
param twitterClientId string = 'bk1oX0tMT1ZOUlNTTktoc0JiTC06MTpjaQ'

@secure()
param twitterClientSecret string = 'xHI7-EwY16c8olpCl9srH5J3K_u9in6hCOY2_QNjLdxdop7kIp'
`;

// Insert the new params after microsoftClientSecret
mainContent = mainContent.replace(
    /(param microsoftClientSecret string = '[^']+')/,
    `$1\n${mainParamsToAdd}`
);

// Add to the module resources params
mainContent = mainContent.replace(
    /(microsoftClientSecret:\s*microsoftClientSecret)/,
    `$1\n    twitterClientId: twitterClientId\n    twitterClientSecret: twitterClientSecret`
);

fs.writeFileSync(mainFile, mainContent, 'utf8');

// resources.bicep
let resFile = 'b:/VS Code/Agents/infra/resources.bicep';
let resContent = fs.readFileSync(resFile, 'utf8');

const resParamsToAdd = `
@secure()
param twitterClientId string
@secure()
param twitterClientSecret string`;

// Add declarations
resContent = resContent.replace(
    /(@secure\(\)\nparam microsoftClientSecret string)/,
    `$1${resParamsToAdd}`
);

// Add to apiApp secrets
const secretToAdd = `
          {
            name: 'twitter-client-id'
            value: '\${twitterClientId}'
          }
          {
            name: 'twitter-client-secret'
            value: '\${twitterClientSecret}'
          }`;

resContent = resContent.replace(
    /(name:\s*'microsoft-client-secret'\s*\n\s*value:\s*'\$\{microsoftClientSecret\}'\s*\n\s*\})/,
    `$1${secretToAdd}`
);

// Try to find if env exists inside containers, else don't map env
// Assuming the user didn't request env mapping explicitly or there is an env array below
const envToAdd = `
            {
              name: 'OAUTH_TWITTER_CLIENT_ID'
              secretRef: 'twitter-client-id'
            }
            {
              name: 'OAUTH_TWITTER_CLIENT_SECRET'
              secretRef: 'twitter-client-secret'
            }`;

if (/(name:\s*'OAUTH_MICROSOFT_CLIENT_SECRET'\s*\n\s*secretRef:\s*'microsoft-client-secret'\s*\n\s*\})/.test(resContent)) {
     resContent = resContent.replace(
        /(name:\s*'OAUTH_MICROSOFT_CLIENT_SECRET'\s*\n\s*secretRef:\s*'microsoft-client-secret'\s*\n\s*\})/,
        `$1${envToAdd}`
     );
}

fs.writeFileSync(resFile, resContent, 'utf8');

console.log('Bicep files updated');
