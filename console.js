export const BORDERS_SIMPLE ={
  tl:"+",
  tc:"+",
  tr:"+",
  cl:"+",
  cc:"+",
  cr:"+",
  bl:"+",
  bc:"+",
  br:"+",
  v:"|",
  h:"-",
}

export const BORDERS_FINE = {
  tl:"╔",
  tc:"╦",
  tr:"╗",
  cl:"╠",
  cc:"╬",
  cr:"╣",
  bl:"╚",
  bc:"╩",
  br:"╝",
  v:"║",
  h:"═",
}

export const BORDERS_SPACE = {
  tl:" ",
  tc:" ",
  tr:" ",
  cl:" ",
  cc:" ",
  cr:" ",
  bl:" ",
  bc:" ",
  br:" ",
  v:" ",
  h:" ",
}


const BORDERS_ALIAS = {
  TOP:{
    LEFT:"tl",
    CENTER:"tc",
    RIGHT:"tr",
    HORIZONTAL:"h",
    TOP:"h",
    BOTTOM:"h",
  },
  BOTTOM:{
    LEFT:"bl",
    CENTER:"bc",
    RIGHT:"br",
    HORIZONTAL:"h",
    TOP:"h",
    BOTTOM:"h",
  },
  LEFT:{
    TOP:"tl",
    CENTER:"cl",
    BOTTOM:"bl",
    VERTICAL:"v",
    LEFT:"v",
    RIGHT:"v",
  },
  RIGHT:{
    TOP:"tr",
    CENTER:"cr",
    BOTTOM:"br",
    VERTICAL:"v",
    LEFT:"v",
    RIGHT:"v",
  },
  // VERTICAL:{
  //   TOP:"v",
  //   CENTER:"v",
  //   BOTTOM:"v",
  //   LEFT:"v",
  //   RIGHT:"v",
  //   // VERTICAL:"h",
  // },
  // HORIZONTAL:{
  //   TOP:"h",
  //   CENTER:"h",
  //   BOTTOM:"h",
  //   LEFT:"h",
  //   RIGHT:"h",
  //   // VERTICAL:"h",
  // },
}
const ANSI_REGEX = /\x1b\[[0-9;]*m/g;

const COLOR_CODES = {
  reset: "\x1b[0m",
  black: "\x1b[30m",
  red: "\x1b[31m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  blue: "\x1b[34m",
  magenta: "\x1b[35m",
  cyan: "\x1b[36m",
  white: "\x1b[37m",

  INFO:"\x1b[36m",
  WARN:"\x1b[33m",
  ERROR:"\x1b[31m",
  SUCCESS:"\x1b[32m",
  TEXT:"\x1b[37m",
};





export function c(...args){
  if(args.length % 2 == 0){
    const pairs = []
    for(let i=0;i<args.length;i+=2){
      pairs.push([args[i], args[i+1]])
    }
    console.log(...pairs.map(([color, text])=> color(color, text)))
  }
}


/**
 * 
 * @param {string} color
 * @param {string} text 
 * @returns 
 */
export function color(color_, text = "") {
    if(!color_) return text;
    const colorElement = color_?.toLowerCase() || "reset";
    
    //ALIAS
    COLOR_CODES.r = COLOR_CODES.red
    COLOR_CODES.g = COLOR_CODES.green
    COLOR_CODES.y = COLOR_CODES.yellow
    COLOR_CODES.b = COLOR_CODES.blue
    COLOR_CODES.w = COLOR_CODES.white
  
    if (text === "") {
      return COLOR_CODES[colorElement]
    }
  
    const prefix = COLOR_CODES[colorElement] || COLOR_CODES.reset;
    const suffix = COLOR_CODES.reset;
  
    return `${prefix}${text}${suffix}`;
  }
  
  
  
  
/**
 * Creates an ASCII box with optional title, colors and custom borders.
 *
 * @param {string | Array[String]} text
 *   Multiline text to be rendered inside the box.
 *
 * @param {Object} options
 * @param {string} [options.title=""]
 *   Optional title rendered in the top border.
 * @param {number} [options.leftMargin=0]
 *   Number of spaces added to the left of the whole box.
 * @param {string} [options.color]
 *   Text color for the box content (ANSI color key used by `c()`).
 * @param {string} [options.titleColor]
 *   Text color for the title (ANSI color key used by `c()`).
 * @param {boolean} [options.titleCenter=true]
 *   Whether the title should be centered in the top border.
 * @param {string} [options.borderColor]
 *   Color applied to the box borders (ANSI color key used by `c()`).
 * @param {Object} [options.customBorders={}]
 *   Custom border charset overriding the default borders.
 * @param {boolean} [options.titleLengthPriority=true]
 *   If true, the box width adapts to fit the full title length when needed.
 *   When enabled, content lines are re-squared to the new width.
 *
 * @returns {string}
 *   The rendered ASCII box as a single string, ready to be printed to console.
 */
  export function createAsciiBox(
    text,  
  {
    leftMargin = 0, 
    colorElement = undefined, 
    
    title = "",
    titleColor=undefined,
    titleCenter=true,
    titleLengthPriority = true,
    
    footer="",
    footerColor=undefined,
    footerCenter=false,
    
    borderColor=undefined,
    customBorders={}, //border charset

    log=true, //auto log to console
  }) {
    
    const titleProps = {text:title, textColor:titleColor, textCenter:titleCenter, textLengthPriority:titleLengthPriority}

    const footerProps = {text:footer, textColor:footerColor, textCenter:footerCenter}

    const borders = {
      ...BORDERS_FINE,
      ...customBorders
    }

    const innerPadding = 1 //1 space in left and one for right
    const borderColorStr = color(borderColor, borders.v)
    const resetColor = color("reset")
    const textColor = colorElement ? color(colorElement) : ""
    
    let {squaredLines, maxLength} = _squareText({text}); // array of strings with equal length

    // TOP AND BOTTOM BORDER
    const boxWidth = maxLength + (innerPadding * 2) + 2 //2 for vertical side borders
    const topBorder = createHorizontalAsciiLine({length: boxWidth, position:"TOP", colorElement:borderColor, customBorders:borders, ...titleProps});
    if(titleLengthPriority){
      const topLen = _realLength(topBorder)
      footerProps.length = topLen
      let {squaredLines:_sl, maxLength:_ml} = _squareText({text,length:topLen-4}); // array of strings with equal length
      squaredLines = _sl
      maxLength = _ml
    }
    const bottomBorder = createHorizontalAsciiLine({length: boxWidth, position:"BOTTOM", colorElement:borderColor, customBorders:borders, ...footerProps});
    
    //CONTENT add vertical borders and padding
    const leftPaddingStr = ' '.repeat(innerPadding);
    const content = squaredLines.map((line) => {
      const rightPaddingStr = ' '.repeat(maxLength - _realLength(line) + innerPadding);
      return `${borderColorStr}${leftPaddingStr}${textColor}${line}${resetColor}${rightPaddingStr}${borderColorStr}`;
    });
    
    const leftMarginStr = " ".repeat(leftMargin)
    const result = [topBorder, ...content, bottomBorder].map(x=>leftMarginStr+x).join('\n');
    if(log) console.log(result)
    return result;
  }






  // -------------- SQUARE TEXT --------------
  function _squareText({
    text,
    length = undefined,
    colorElement=undefined,
  }) {
    const _lines = typeof text === "string" ? text.split("\n") : text;
    const lines = _lines.flatMap(line=> line.split("\n"))
    const maxLength = lines.reduce((acc, v) => Math.max(acc, _realLength(v)), 0)
    const finalLength = length || maxLength

    const coloredLines = colorElement ? lines.map(line => color(colorElement, line)) : lines;
    const result = coloredLines.map(line=> line + " ".repeat(finalLength - _realLength(line)))


    return {
      squaredText: result.join('\n'),
      squaredLines: result,
      maxLength: finalLength,
    }
    
  }

  function _realLength(str =""){
    return str.replace(ANSI_REGEX, "").length;
  }

  function _stripAnsi(str=""){
    return str.replace(ANSI_REGEX, "");
  }

  function _fitText(text, maxLen, mode = "truncate") {
    
    const t = String(text ?? "").replace(/\n/g, " ");
    if (maxLen <= 0) return "";
  
    // no intentamos “cortar” secuencias ANSI aquí; lo ideal es que text venga sin ANSI
    // (o que uses c() por fuera). Para títulos normales va perfecto.
    if (_realLength(t) <= maxLen) return t;
  
    if (mode === "ellipsis") {
      if (maxLen <= 3) return ".".repeat(maxLen);
      return _stripAnsi(t).slice(0, maxLen - 3) + "...";
    }
  
    // truncate
    return stripAnsi(t).slice(0, maxLen);
  }



  // -------------- HORIZONTAL ASCII LINE --------------
  export function createHorizontalAsciiLine({
    text="",
    length=0,
    position="HORIZONTAL",
    leftPadding = 0,
    colorElement = "reset",
    customBorders={},
    textColor=undefined,
    textCenter=true,
    textLengthPriority = false,     // si true: la línea se adapta al texto (min: 2 + title + 2)
    titleWrap = "ellipsis",         // "ellipsis" | "truncate" (wrap real no aplica en 1 línea)
    minTextPadding = 1 // 1 es la esquina, N será: (1 esquina, N-1 relleno)
  }) {
    const borders = {...BORDERS_FINE,...customBorders}

    text.replace(/\n/g, ' ')

    const leftKey = BORDERS_ALIAS[position]?.LEFT || "tl"
    const rightKey = BORDERS_ALIAS[position]?.RIGHT || "tr"
    const horizontalKey = "h"
    const horizontal = borders[horizontalKey];
    const borderL = borders[leftKey];
    const borderR = borders[rightKey];
    const leftMarginStr = " ".repeat(leftPadding);
    const rawText = String(text ?? "").replace(/\n/g, " ");
    
    // -------- NO TEXT --------
    if (!rawText) {
      const innerLength = Math.max(0, length - 2);
      const line =
        color(colorElement) +
        borderL +
        horizontal.repeat(innerLength) +
        borderR +
        color("reset");
  
      return leftMarginStr + line;
    }



    // -------- WITH TEXT --------
  
    let finalLength = length;
    if (textLengthPriority) {
      const minTotalLength = 2 + 2 + _realLength(rawText); //dos caracteres por lado
      if (!finalLength || finalLength < minTotalLength) finalLength = minTotalLength;
    }
    const innerLength = Math.max(0, finalLength - 2);

    


    // limpiamos y cortamos título si hace falta
    const cleanTitle = _fitText(rawText, innerLength, titleWrap);
    const titleLen = _realLength(cleanTitle);

    let leftFill = 0;
    let rightFill = 0;
    
    const minHFill = Math.max(0, (minTextPadding || 1) - 1);

    if (textCenter) {
      leftFill = Math.floor((innerLength - titleLen) / 2);
      rightFill = innerLength - titleLen - leftFill;

      // aplica mínimo padding a ambos lados si cabe
      if (leftFill < minHFill || rightFill < minHFill) {
        const needLeft = Math.max(0, minHFill - leftFill);
        const needRight = Math.max(0, minHFill - rightFill);
        const totalNeed = needLeft + needRight;

        // intentamos “robar” espacio al lado que más tenga
        const extraLeft = Math.max(0, leftFill - minHFill);
        const extraRight = Math.max(0, rightFill - minHFill);
        const canGive = extraLeft + extraRight;

        if (canGive >= totalNeed) {
          // redistribución simple: reducimos del lado con más “extra”
          let takeFromLeft = Math.min(extraLeft, totalNeed);
          let takeFromRight = totalNeed - takeFromLeft;

          if (takeFromRight > extraRight) {
            takeFromRight = extraRight;
            takeFromLeft = totalNeed - takeFromRight;
          }

          leftFill -= takeFromLeft;
          rightFill -= takeFromRight;

          leftFill = Math.max(leftFill, minHFill);
          rightFill = Math.max(rightFill, minHFill);
        } 
      }
    } else {
      // alineado izquierda: aplicamos mínimo padding en el lado izquierdo si cabe
      leftFill = minHFill;
      rightFill = innerLength - titleLen - leftFill;

      // si no cabe, reducimos padding hasta 0 antes de recortar más (el título ya está fit)
      if (rightFill < 0) {
        const overflow = -rightFill;
        const reducible = Math.min(leftFill, overflow);
        leftFill -= reducible;
        rightFill = innerLength - titleLen - leftFill;
        if (rightFill < 0) rightFill = 0;
      }
    }

    const line =
      color(colorElement, borderL +horizontal.repeat(leftFill)) +
      color(textColor, cleanTitle) +
      color(colorElement,horizontal.repeat(rightFill)) +
      color(colorElement, borderR)

    return leftMarginStr + line;

  }
  
  






  

  
  
  /**
   * 
    * @param {string[][]} mat - The 2D matrix containing the table data.
    * @param {Object} [options] - An object containing optional settings.
    * @param {boolean} [options.outerBox=false] - Include an outer box border.
    * @param {boolean} [options.separatorHeader=false] - Add a separator below the header.
    * @param {boolean} [options.separatorAll=false] - Add separators between all rows.
    * @param {boolean} [options.verticalSeparator=true] - Add separators between all columns.
    * @param {number} [options.paddingH=1] - Horizontal cell padding.
    * @param {number} [options.paddingV=0] - Vertical cell padding.
    * @param {string} [options.headerColor="cyan"] - Color for the header cells.
    * @param {string} [options.cellColor="reset"] - Color for the non-header cells.
    * @param {string} [options.borderColor="white"] - Color for the table borders.
    * @param {boolean} [options.autoConsoleLog=true] - Automatically log the table to the console.
    * @param {boolean} [options.allRowsEqualHeight=false] - Make all rows same heigth even if the current row dont have breaklines.
    * @returns {string} The generated ASCII table string.
 */
  export function createAsciiTable(mat,options,borders){
    const OPT={
      outerBox:false,
      separatorHeader:true,
      separatorAll:false,
      verticalSeparator:true,
      paddingH:0,
      paddingV:0,
      headerColor:undefined,
      cellColor:undefined,
      borderColor:undefined,
      autoConsoleLog:true,
      allRowsEqualHeight:false,
      maxFieldLength: undefined,
      ...options
    }
    let result = ""
    const BORDERS={
      ...BORDERS_FINE,
      ...borders
    }

    const colors = mat.map(row=>row.map(x=>
        typeof x === "string" ? "green" :
        typeof x === "number" ? "yellow" :
        typeof x === "boolean" ? "blue" :
        x instanceof Date ? "red" :
        "white" 
    ))
  

    const toStringer = (x) => {
      if (typeof x === "string") return x;
      if (x instanceof Date) return x.toISOString();
      return String(x);
    }

    // Logic to handle maxFieldLength
    const applyMaxFieldLength = (str) => {
      if (OPT.maxFieldLength && str.length > OPT.maxFieldLength) {
        return str.slice(0, OPT.maxFieldLength - 3) + "...";
      }
      return str;
    }
    
    if (OPT.borderColor) {
      for (const key in BORDERS) {
        BORDERS[key] = color(OPT.borderColor,BORDERS[key]);
      }
    }
    
    mat = mat.map(x=>x.map(y=>applyMaxFieldLength(toStringer(y))))
    const matWithBreakLines = mat.map(x=>x.map(y=>y.split("\n")))
  
    const padh = " ".repeat(OPT.paddingH)
  
    if (mat.length === 0) return
    if(!mat.every(line=>Array.isArray(line))) return
  
    //this number contains the colum number (not all rows required to be same length)
    const maxLineLength = mat.reduce((acc,v)=>Math.max(acc,v.length),0)

    //this array contains every row's height
    const maxRowHeight = matWithBreakLines.map(line=>line.reduce((acc,v)=>Math.max(acc,v.length),0))
    const maxRowHeightTotal = maxRowHeight.reduce((acc,v)=>Math.max(acc,v))

    //this array contains every column's width
    const columLengths = Array.from({length:maxLineLength}).fill(0)
    for(let i=0;i<mat.length;i++){ //fila 
      for(let j=0;j<mat[i].length;j++){//columna
        const strLen = matWithBreakLines[i][j].reduce((acc,v)=>Math.max(acc,v.length),0)
        // const strLen = mat[i][j].length
        if(columLengths[j] < strLen){
          columLengths[j] = strLen
        }
      }
    }
  

    const getLineSeparator = (cl=BORDERS.cl,cc=BORDERS.cc,cr=BORDERS.cr)=> {
      const l = OPT.outerBox?cl:""
      const r = OPT.outerBox?cr:""
      return l + columLengths.map(x=>BORDERS.h.repeat(x + OPT.paddingH*2)).join(cc) + r
    }
  
    //PRINT THE TABLE
  
    //outerbox top line
    if(OPT.outerBox){
      result+=getLineSeparator(BORDERS.tl,BORDERS.tc,BORDERS.tr) + "\n"
    }



    function getLine(matLine,i){
      let lineResult = ""
      //outerbox left
      if(OPT.outerBox){
        lineResult+=BORDERS.v
      }
  
      for(let j=0;j<matLine.length;j++){//columna
        const str = matLine[j]
        const endPad = columLengths[j] - str.length
        
        //cell
        let content = padh + str + " ".repeat(endPad) + padh
        if(i===0 && OPT.headerColor){
          content = color(OPT.headerColor,content)
        }else if(OPT.cellColor){
          content = color(OPT.cellColor,content)
        } else{
          // content = c(COLOR_CODES[colors[i][j]], content)
          content = COLOR_CODES[colors[i][j]] + content
        }
        lineResult += content
  
        //cell separator
        if(j<matLine.length-1){
          lineResult += OPT.verticalSeparator?BORDERS.v:""
        }
      }
  
      //outerbox right
      if(OPT.outerBox){
        lineResult+=BORDERS.v
      }

      return lineResult
    }

    
    // IMPRIME LA TABLA
    for(let i=0;i<mat.length;i++){ //fila 
      
      //an empty line with only separators
      const paddV = getLine(Array.from({length:maxLineLength}).map((_,j)=>" ".repeat(columLengths[j])),i)+"\n"
      
      //top padding
      if(OPT.paddingV > 0){
        result +=  paddV.repeat(OPT.paddingV)
      }

      //line content
      //print all lines rows
      const lineHeight = maxRowHeight[i]
      for(let k=0;k<lineHeight;k++){
        result += getLine(matWithBreakLines[i].map(x=>x[k] || ""),i) + "\n"
      }

      //add lines to equal height
      if(OPT.allRowsEqualHeight && lineHeight < maxRowHeightTotal){
        result+= paddV.repeat(maxRowHeightTotal-lineHeight)
      }

      //bottom padding
      if(OPT.paddingV >0){
        result+= paddV.repeat(OPT.paddingV)
      }


      //line separator
      if(
        (i<mat.length-1 && OPT.separatorAll) ||  //separator between all lines
        (i===0 && OPT.separatorHeader && mat.length>1)  //separator only for header
      ){
        result +=  getLineSeparator() + "\n"
      }
    }
  
    //outerbox bottom
    if(OPT.outerBox){
      result+=getLineSeparator(BORDERS.bl,BORDERS.bc,BORDERS.br)
    }
  
  
    if(OPT.autoConsoleLog){
      console.log(result)
    }
    return result
  }