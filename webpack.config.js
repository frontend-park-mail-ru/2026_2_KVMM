'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const MiniCssExtractPlugin = require('mini-css-extract-plugin');
const CssMinimizerPlugin = require('css-minimizer-webpack-plugin');
const MinimizerPlugin = require('minimizer-webpack-plugin');
const { DefinePlugin } = require('webpack');
const { registerOnlineConfMock } = require('./server/dev/onlineconfMock');

const srcDir = path.resolve(__dirname, 'src');
const distDir = path.resolve(__dirname, 'dist');
const packagesDir = path.resolve(__dirname, 'packages');
const SW_FILE = 'sw.js';
const ONLINECONF_DIR = 'onlineconf';
const SW_MANIFEST = /(["'])__NEXLY_MANIFEST__\1/;
const PRELOAD_FONTS = /^assets\/inter-(latin|cyrillic)-(400|600)\.[0-9a-f]+\.woff2$/;

const assetDirectory = (entryName) => entryName === ONLINECONF_DIR ? `${ONLINECONF_DIR}/assets` : 'assets';

/**
 * Добавляет в index.html предзагрузку основных начертаний Inter. Браузер качает шрифты сразу, вместе со скриптом, а не когда страница уже нарисовала текст, поэтому текст не перерисовывается из запасного шрифта в Inter.
 */
class FontPreloadPlugin {
    apply(compiler) {
        compiler.hooks.compilation.tap('FontPreload', (compilation) => {
            HtmlWebpackPlugin.getHooks(compilation).alterAssetTagGroups.tap('FontPreload', (data) => {
                const links = Object.keys(compilation.assets)
                    .filter((name) => PRELOAD_FONTS.test(name))
                    .sort()
                    .map((name) =>
                        HtmlWebpackPlugin.createHtmlTagObject('link', {
                            rel: 'preload',
                            href: `/${name}`,
                            as: 'font',
                            type: 'font/woff2',
                            crossorigin: true,
                        }),
                    );
                data.headTags.unshift(...links);
                return data;
            });
        });
    }
}

/**
 * Вписывает в service worker список файлов сборки и версию: воркер кеширует их при установке, а новая версия сборки заменяет старый кеш.
 */
class ServiceWorkerManifestPlugin {
    apply(compiler) {
        const { Compilation, sources } = compiler.webpack;
        compiler.hooks.thisCompilation.tap('ServiceWorkerManifest', (compilation) => {
            compilation.hooks.processAssets.tap(
                { name: 'ServiceWorkerManifest', stage: Compilation.PROCESS_ASSETS_STAGE_REPORT },
                (assets) => {
                    if (!assets[SW_FILE]) {
                        return;
                    }
                    const files = Object.keys(assets)
                        .filter((name) => name !== SW_FILE && !name.startsWith(`${ONLINECONF_DIR}/`) && !/\.(map|txt)$/.test(name))
                        .map((name) => `/${name}`)
                        .sort();
                    const version = crypto.createHash('sha256').update(files.join('\n')).digest('hex').slice(0, 12);
                    const manifest = JSON.stringify(JSON.stringify({ version, assets: files }));
                    const source = assets[SW_FILE].source().toString().replace(SW_MANIFEST, () => manifest);
                    compilation.updateAsset(SW_FILE, new sources.RawSource(source));
                },
            );
        });
    }
}

const backPublicDir = path.resolve(process.env.BACK_PUBLIC_DIR || path.join(__dirname, '..', 'back', 'pkg', 'public'));

module.exports = (env, argv) => {
    const isProduction = argv.mode === 'production';
    const onlineConfMock = process.env.ONLINECONF_MOCK || '';
    const useOnlineConfMock = !isProduction && ['1', 'guest', 'member'].includes(onlineConfMock);
    const hash = isProduction ? '.[contenthash:8]' : '';

    return {
        entry: {
            main: path.join(srcDir, 'index.ts'),
            sw: path.join(srcDir, 'sw', 'sw.ts'),
            [ONLINECONF_DIR]: path.join(srcDir, ONLINECONF_DIR, 'index.ts'),
        },
        output: {
            path: distDir,
            publicPath: '/',
            filename: ({ chunk }) => chunk.name === 'sw' ? SW_FILE : `${assetDirectory(chunk.name)}/[name]${hash}.js`,
            assetModuleFilename: 'assets/[name].[contenthash:8][ext]',
            clean: true,
        },
        devtool: isProduction ? 'source-map' : 'eval-cheap-module-source-map',
        resolve: {
            extensions: ['.ts', '.js'],
            alias: {
                '@': srcDir,
            },
        },
        module: {
            rules: [
                {
                    test: /\.ts$/,
                    include: srcDir,
                    type: 'javascript/auto',
                    use: 'babel-loader',
                },
                {
                    test: /\.js$/,
                    include: packagesDir,
                    use: 'babel-loader',
                },
                {
                    test: /\.scss$/,
                    use: [
                        MiniCssExtractPlugin.loader,
                        { loader: 'css-loader', options: { importLoaders: 2 } },
                        'postcss-loader',
                        'sass-loader',
                    ],
                },
                {
                    test: /\.(svg|png|jpe?g|gif|webp|woff2?)$/i,
                    type: 'asset/resource',
                },
            ],
        },
        plugins: [
            new HtmlWebpackPlugin({
                template: path.join(srcDir, 'index.html'),
                favicon: path.join(srcDir, 'components', 'Logo', 'logo.svg'),
                chunks: ['main'],
            }),
            new HtmlWebpackPlugin({
                template: path.join(srcDir, ONLINECONF_DIR, 'index.html'),
                filename: `${ONLINECONF_DIR}/index.html`,
                chunks: [ONLINECONF_DIR],
            }),
            new FontPreloadPlugin(),
            new DefinePlugin({
                SERVICE_WORKER: JSON.stringify(isProduction),
                ONLINECONF_DEV_MOCK: JSON.stringify(useOnlineConfMock),
            }),
            new ServiceWorkerManifestPlugin(),
            new MiniCssExtractPlugin({
                filename: ({ chunk }) => `${assetDirectory(chunk.name)}/[name]${hash}.css`,
            }),
        ],
        optimization: {
            minimizer: [
                '...',
                new CssMinimizerPlugin({
                    minimizerOptions: { preset: ['default', { minifyGradients: false }] },
                }),
                new MinimizerPlugin({
                    test: /\.(png|jpe?g)$/i,
                    minify: MinimizerPlugin.napiRsImageMinify,
                }),
                new MinimizerPlugin({
                    test: /\.svg$/i,
                    minify: {
                        implementation: MinimizerPlugin.svgoMinify,
                        options: {
                            encodeOptions: {
                                plugins: [{ name: 'preset-default', params: { overrides: { cleanupIds: false } } }],
                            },
                        },
                    },
                }),
            ],
        },
        devServer: {
            port: Number(process.env.PORT) || 8001,
            setupMiddlewares(middlewares, devServer) {
                if (useOnlineConfMock) {
                    registerOnlineConfMock(devServer.app, onlineConfMock);
                }
                return middlewares;
            },
            historyApiFallback: {
                rewrites: [
                    { from: /^\/onlineconf\/?$/, to: `/${ONLINECONF_DIR}/index.html` },
                    { from: /^\/onlineconf\//, to: ({ parsedUrl }) => parsedUrl.pathname },
                ],
            },
            static: fs.existsSync(backPublicDir) ? [{ directory: backPublicDir, publicPath: '/public' }] : false,
            proxy: [
                {
                    context: ['/api'],
                    target: process.env.BACKEND_URL || 'http://localhost:8080',
                    changeOrigin: true,
                    ws: true,
                },
            ],
        },
    };
};
