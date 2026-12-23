const nodemailer = require('nodemailer');

function normalizeMailConfig(input = {}) {
  const config = {
    sender: String(input.sender || '').trim(),
    recipient: String(input.recipient || '').trim(),
    host: String(input.host || '').trim(),
    port: Number(input.port || 465),
    secure: input.secure !== false
  };
  const email = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
  if (!email.test(config.sender) || !email.test(config.recipient)) throw new Error('请填写有效的发件和收件邮箱。');
  if (!/^[a-zA-Z0-9.-]+$/.test(config.host) || !Number.isInteger(config.port) || config.port < 1 || config.port > 65535) {
    throw new Error('请填写有效的 SMTP 服务器和端口。');
  }
  return config;
}

async function sendTestMail(input, password) {
  const config = normalizeMailConfig(input);
  if (!password) throw new Error('请填写邮箱授权码或应用专用密码。');
  const transport = nodemailer.createTransport({
    host: config.host, port: config.port, secure: config.secure,
    requireTLS: !config.secure,
    auth: { user: config.sender, pass: password },
    connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 20000
  });
  try {
    const result = await transport.sendMail({
      from: config.sender, to: config.recipient,
      subject: 'Imwriter 测试邮件',
      text: '这是一封来自 Imwriter 的测试邮件。收到此邮件说明邮件发送配置已生效。'
    });
    if (!result.accepted?.length) throw new Error('收件服务器未接受邮件。');
  } catch (error) {
    if (error.code === 'EAUTH') throw new Error('邮箱认证失败，请检查发件邮箱和授权码。');
    if (['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'ENOTFOUND', 'ECONNREFUSED'].includes(error.code)) {
      throw new Error('无法连接 SMTP 服务器，请检查地址、端口和网络。');
    }
    throw new Error('邮件发送失败，请检查邮箱服务商的 SMTP 设置与发件权限。');
  } finally {
    transport.close();
  }
}

module.exports = { normalizeMailConfig, sendTestMail };
