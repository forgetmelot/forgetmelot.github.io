#!/usr/bin/env node

const fs = require('fs');
const path = require('path');

const projectRoot = path.resolve(__dirname, '..');
const csvPath = path.join(projectRoot, 'birds.csv');
const templatePath = path.join(projectRoot, 'birds', 'template.html');
const birdsDir = path.join(projectRoot, 'birds');
const siteScriptPath = path.join(projectRoot, 'js', 'script.js');

function slugifySpeciesName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text.charAt(index);
    const nextCharacter = text.charAt(index + 1);

    if (inQuotes) {
      if (character === '"') {
        if (nextCharacter === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += character;
      }
      continue;
    }

    if (character === '"') {
      inQuotes = true;
      continue;
    }

    if (character === ',') {
      row.push(field);
      field = '';
      continue;
    }

    if (character === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      continue;
    }

    if (character !== '\r') {
      field += character;
    }
  }

  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }

  const headers = rows.shift() || [];
  return rows
    .filter((values) => values.join('').trim().length > 0)
    .map((values) => {
      const record = {};
      headers.forEach((header, index) => {
        record[header.trim()] = (values[index] || '').trim();
      });
      return record;
    });
}

function getImageReferencesFromBirdPages() {
  const imageNames = new Set();
  const imagePattern = /src=["']\.\.\/images\/([^"']+)["']/g;

  fs.readdirSync(birdsDir)
    .filter((fileName) => fileName.endsWith('.html') && fileName !== 'template.html')
    .forEach((fileName) => {
      const filePath = path.join(birdsDir, fileName);
      const content = fs.readFileSync(filePath, 'utf8');
      let match;

      while ((match = imagePattern.exec(content)) !== null) {
        imageNames.add(match[1]);
      }
    });

  return Array.from(imageNames).sort();
}

function getMissingLinksFromBirdPages() {
  const missingLinks = [];
  const linkPattern = /\bhref\s*=\s*(["'])(.*?)\1/gi;

  fs.readdirSync(birdsDir)
    .filter((fileName) => fileName.endsWith('.html') && fileName !== 'template.html')
    .forEach((fileName) => {
      const filePath = path.join(birdsDir, fileName);
      const content = fs.readFileSync(filePath, 'utf8');
      let match;

      while ((match = linkPattern.exec(content)) !== null) {
        const href = match[2].trim();
        if (!href || href.startsWith('#') || /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(href)) {
          continue;
        }

        const target = href.split(/[?#]/, 1)[0];
        if (!target) continue;

        const encodedTarget = target.replace(/&amp;/g, '&');
        let decodedTarget;
        try {
          decodedTarget = decodeURIComponent(encodedTarget);
        } catch (error) {
          if (!(error instanceof URIError)) throw error;
          decodedTarget = encodedTarget;
        }

        const targetPath = target.startsWith('/')
          ? path.join(projectRoot, decodedTarget.replace(/^\/+/, ''))
          : path.resolve(path.dirname(filePath), decodedTarget);

        if (!fs.existsSync(targetPath)) {
          missingLinks.push({
            fileName: path.relative(projectRoot, filePath),
            href,
          });
        }
      }
    });

  return missingLinks;
}

function getExistingImageNames() {
  return new Set(
    fs.readdirSync(path.join(projectRoot, 'images'))
      .filter((fileName) => fileName !== '.DS_Store')
  );
}

function getBirdTagOptions() {
  const content = fs.readFileSync(siteScriptPath, 'utf8');
  const match = content.match(/var BIRD_TAG_OPTIONS = \{([\s\S]*?)\n\s*\};/);

  if (!match) {
    return new Set();
  }

  const options = new Set();
  const keyPattern = /^\s*(?:'([^']+)'|([A-Za-z][A-Za-z0-9_]*))\s*:/gm;
  let keyMatch;

  while ((keyMatch = keyPattern.exec(match[1])) !== null) {
    options.add(keyMatch[1] || keyMatch[2]);
  }

  return options;
}

function printUnrenderedTags() {
  const tagOptions = getBirdTagOptions();
  const pageFiles = fs.readdirSync(birdsDir)
    .filter((fileName) => fileName.endsWith('.html') && fileName !== 'template.html')
    .map((fileName) => path.join(birdsDir, fileName));
  const mePagePath = path.join(projectRoot, 'me.html');
  if (fs.existsSync(mePagePath)) pageFiles.push(mePagePath);

  const unrenderedTags = [];
  const dataTagsPattern = /data-tags\s*=\s*["']([^"']*)["']/g;

  pageFiles.forEach((filePath) => {
    const content = fs.readFileSync(filePath, 'utf8');
    let match;

    while ((match = dataTagsPattern.exec(content)) !== null) {
      match[1]
        .split(',')
        .map((tag) => tag.trim())
        .filter((tag) => tag && !tagOptions.has(tag))
        .forEach((tag) => {
          unrenderedTags.push({
            fileName: path.relative(projectRoot, filePath),
            tag,
          });
        });
    }
  });

  if (!unrenderedTags.length) {
    console.log('No tags mentioned without a matching global option.');
    return;
  }

  console.log('Tags mentioned but not rendered from the global options:');
  unrenderedTags.forEach(({ fileName, tag }) => console.log(`- ${fileName}: ${tag}`));
}

function printMissingImages() {
  const referencedImages = getImageReferencesFromBirdPages();
  const existingImages = getExistingImageNames();
  const missingImages = referencedImages.filter((fileName) => !existingImages.has(fileName));

  if (!missingImages.length) {
    console.log('No missing bird images found.');
    return;
  }

  console.log('Missing bird images mentioned in current bird pages:');
  missingImages.forEach((fileName) => console.log(`- ${fileName}`));
}

function printMissingLinks() {
  const missingLinks = getMissingLinksFromBirdPages();

  if (!missingLinks.length) {
    console.log('No missing links found in bird pages.');
    return;
  }

  console.log('Missing links in bird pages:');
  missingLinks.forEach(({ fileName, href }) => console.log(`- ${fileName}: ${href}`));
}

function getFamilySubtexts() {
  const content = fs.readFileSync(siteScriptPath, 'utf8');
  const match = content.match(/var FAMILY_SUBTEXTS = \{([\s\S]*?)\n\s*\};/);

  if (!match) {
    return {};
  }

  const familySubtexts = {};
  const body = match[1];

  body.replace(/^\s*([A-Za-z][A-Za-z0-9_]*):/gm, (fullMatch, familyName) => {
    familySubtexts[familyName] = true;
  });

  return familySubtexts;
}

function getOrderSubtexts() {
  const content = fs.readFileSync(siteScriptPath, 'utf8');
  const match = content.match(/var ORDER_SUBTEXTS = \{([\s\S]*?)\n\s*\};/);

  if (!match) {
    return {};
  }

  const orderSubtexts = {};
  const body = match[1];

  body.replace(/^\s*([A-Za-z][A-Za-z0-9_]*):/gm, (fullMatch, orderName) => {
    orderSubtexts[orderName] = true;
  });

  return orderSubtexts;
}

function printMissingOrderDescriptions(birds) {
  const orderSubtexts = getOrderSubtexts();
  const presentOrders = [...new Set(
    birds
      .filter((bird) => bird.order || bird.Order)
      .map((bird) => getBirdValue(bird, ['order', 'Order']))
      .filter(Boolean)
  )].sort();

  const missingOrderDescriptions = presentOrders.filter((orderName) => !orderSubtexts[orderName]);

  if (!missingOrderDescriptions.length) {
    console.log('No orders missing description names in js/script.js.');
    return;
  }

  console.log('Orders missing description names in js/script.js:');
  missingOrderDescriptions.forEach((orderName) => console.log(`- ${orderName}`));
}

function printMissingFamilyDescriptions(birds) {
  const familySubtexts = getFamilySubtexts();
  const presentFamilies = [...new Set(
    birds
      .filter((bird) => bird.family || bird.Family)
      .map((bird) => getBirdValue(bird, ['family', 'Family']))
      .filter(Boolean)
  )].sort();

  const missingFamilyDescriptions = presentFamilies.filter((familyName) => !familySubtexts[familyName]);

  if (!missingFamilyDescriptions.length) {
    console.log('No families missing description names in js/script.js.');
    return;
  }

  console.log('Families missing description names in js/script.js:');
  missingFamilyDescriptions.forEach((familyName) => console.log(`- ${familyName}`));
}

function getBirdValue(bird, keys) {
  for (const key of keys) {
    if (bird[key]) return bird[key];
  }
  return '';
}

function buildTaxonomyLines(order, family, indent = '') {
  const lineIndent = indent || '          ';
  return [
    `${lineIndent}<p class="taxonomy">Order: ${order}</p>`,
    `${lineIndent}<p class="taxonomy">Family: ${family}</p>`,
  ].join('\n');
}

function getIndentation(content, pattern) {
  const match = content.match(pattern);
  return match ? match[1] : '';
}

function ensureTaxonomyLines(content, order, family) {
  const taxonomyPattern = /\n([ \t]*)<p class="taxonomy">Order:[\s\S]*?\n\1<p class="taxonomy">Family:[\s\S]*?<\/p>/m;
  const anchorIndent = getIndentation(content, /^(\s*)<p class="other-names">/m)
    || getIndentation(content, /^(\s*)<h2 class="latin">/m)
    || '          ';
  const taxonomyLines = buildTaxonomyLines(order, family, anchorIndent);

  if (taxonomyPattern.test(content)) {
    return content.replace(taxonomyPattern, `\n${taxonomyLines}`);
  }

  const otherNamesPattern = /(<p class="other-names">[\s\S]*?<\/p>)/m;
  const latinPattern = /(<h2 class="latin">[\s\S]*?<\/h2>)/m;

  if (otherNamesPattern.test(content)) {
    return content.replace(otherNamesPattern, `$1\n${taxonomyLines}`);
  }

  if (latinPattern.test(content)) {
    return content.replace(latinPattern, `$1\n${taxonomyLines}`);
  }

  return content;
}

function syncTemplateFile() {
  const template = fs.readFileSync(templatePath, 'utf8');
  const updated = ensureTaxonomyLines(template, '{{order}}', '{{family}}');

  if (updated !== template) {
    fs.writeFileSync(templatePath, updated, 'utf8');
    console.log('Updated birds/template.html');
  }
}

function applyOtherNames(content, otherNames) {
  const otherNamesLine = `<p class="other-names">Other names: ${otherNames}</p>`;

  if (otherNames) {
    if (/<p class="other-names">[\s\S]*?<\/p>/.test(content)) {
      return content.replace(/<p class="other-names">[\s\S]*?<\/p>/, otherNamesLine);
    }

    if (/<h2 class="latin">[\s\S]*?<\/h2>/.test(content)) {
      return content.replace(
        /(<h2 class="latin">[\s\S]*?<\/h2>)/,
        `$1\n          ${otherNamesLine}`
      );
    }

    return content;
  }

  return content.replace(/\n?[ \t]*<p class="other-names">[\s\S]*?<\/p>\n?/m, '\n');
}

function applyHiddenSearchable(content, hiddenSearchable) {
  const hiddenLine = `<p class="hidden-searchable">${hiddenSearchable}</p>`;

  if (hiddenSearchable) {
    if (/<p class="hidden-searchable">[\s\S]*?<\/p>/.test(content)) {
      return content.replace(
        /<p class="hidden-searchable">[\s\S]*?<\/p>/,
        hiddenLine
      );
    }

    if (/<p class="other-names">[\s\S]*?<\/p>/.test(content)) {
      return content.replace(
        /(<p class="other-names">[\s\S]*?<\/p>)/,
        `$1\n          ${hiddenLine}`
      );
    }

    if (/<h2 class="latin">[\s\S]*?<\/h2>/.test(content)) {
      return content.replace(
        /(<h2 class="latin">[\s\S]*?<\/h2>)/,
        `$1\n          ${hiddenLine}`
      );
    }

    return content;
  }

  return content.replace(/\n?[ \t]*<p class="hidden-searchable">[\s\S]*?<\/p>\n?/m, '\n');
}

function updateBirdPageContent(content, bird) {
  const title = bird.species || '';
  const scientificName = bird.scientific_name || 'Scientific';
  const otherNames = (bird.other_name || '').trim();
  const hiddenSearchable = (
    getBirdValue(bird, ['hidden_searchable', 'hidden searchable'])
  ).trim();
  const order = getBirdValue(bird, ['order', 'Order']);
  const family = getBirdValue(bird, ['family', 'Family']);

  let updated = content
    .replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`)
    .replace(/<h1>[^<]*<\/h1>/, `<h1>${title}</h1>`)
    .replace(/<h2 class="latin">[^<]*<\/h2>/, `<h2 class="latin">${scientificName}</h2>`);

  updated = applyOtherNames(updated, otherNames);
  updated = applyHiddenSearchable(updated, hiddenSearchable);
  updated = ensureTaxonomyLines(updated, order, family);
  return updated;
}

function fillTemplate(template, bird) {
  const title = bird.species;
  const scientificName = bird.scientific_name || 'Scientific';
  const otherNames = (bird.other_name || '').trim();
  const hiddenSearchable = (
    getBirdValue(bird, ['hidden_searchable', 'hidden searchable'])
  ).trim();
  const order = getBirdValue(bird, ['order', 'Order']);
  const family = getBirdValue(bird, ['family', 'Family']);

  let output = template
    .replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`)
    .replace(/<h1>[^<]*<\/h1>/, `<h1>${title}</h1>`)
    .replace(/<h2 class="latin">[^<]*<\/h2>/, `<h2 class="latin">${scientificName}</h2>`)
    .replace(/{{order}}/g, order)
    .replace(/{{family}}/g, family);

  output = applyOtherNames(output, otherNames);
  output = applyHiddenSearchable(output, hiddenSearchable);
  return output;
}

function main() {
  const csvText = fs.readFileSync(csvPath, 'utf8');
  const birds = parseCsv(csvText);

  printMissingImages();
  printMissingLinks();
  printUnrenderedTags();
  printMissingOrderDescriptions(birds);
  printMissingFamilyDescriptions(birds);
  syncTemplateFile();
  syncExistingBirdPages(birds);

  const template = fs.readFileSync(templatePath, 'utf8');

  const existingPages = new Set(
    fs.readdirSync(birdsDir)
      .filter((fileName) => fileName.endsWith('.html') && fileName !== 'template.html')
  );

  const createdFiles = [];

  birds.forEach((bird) => {
    if (!bird.species) return;

    const fileName = `${slugifySpeciesName(bird.species)}.html`;
    if (existingPages.has(fileName)) return;

    const outputPath = path.join(birdsDir, fileName);
    const output = fillTemplate(template, bird);
    fs.writeFileSync(outputPath, output, 'utf8');
    createdFiles.push(fileName);
  });

  if (!createdFiles.length) {
    console.log('No missing bird pages found.');
    return;
  }

  console.log(`Created ${createdFiles.length} bird page${createdFiles.length === 1 ? '' : 's'}:`);
  createdFiles.forEach((fileName) => console.log(`- birds/${fileName}`));
}

function syncExistingBirdPages(birds) {
  const birdBySlug = new Map(
    birds
      .filter((bird) => bird.species)
      .map((bird) => [slugifySpeciesName(bird.species), bird])
  );

  fs.readdirSync(birdsDir)
    .filter((fileName) => fileName.endsWith('.html') && fileName !== 'template.html')
    .forEach((fileName) => {
      const bird = birdBySlug.get(fileName.replace(/\.html$/, ''));
      if (!bird) return;

      const filePath = path.join(birdsDir, fileName);
      const original = fs.readFileSync(filePath, 'utf8');
      const updated = updateBirdPageContent(original, bird);

      if (updated !== original) {
        fs.writeFileSync(filePath, updated, 'utf8');
      }
    });
}

main();